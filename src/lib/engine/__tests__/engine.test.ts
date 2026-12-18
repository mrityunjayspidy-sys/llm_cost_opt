import { describe, expect, test } from "vitest";
import {
  computeRawMonthlyCost,
  computeStandaloneLeverSavings,
  optimizeLine,
  optimizeWorkload,
  type ModelPricing,
  type WorkloadLine,
} from "@/lib/engine";

// Synthetic unit-test fixtures with round numbers for exact hand verification.
// Real verified provider pricing lives strictly in src/data/models.ts.
const FIXTURE_CATALOG: readonly ModelPricing[] = [
  {
    provider: "openai",
    modelId: "fixture-openai-flagship",
    displayName: "Fixture OpenAI Flagship",
    tier: "flagship",
    inputPer1M: 10,
    outputPer1M: 30,
    cacheWritePer1M: 10,
    cacheReadPer1M: 2,
    batchDiscount: 0.5,
    sourceUrl: "https://example.test/openai",
    checkedOn: "2026-12-18",
  },
  {
    provider: "anthropic",
    modelId: "fixture-anthropic-flagship",
    displayName: "Fixture Anthropic Flagship",
    tier: "flagship",
    inputPer1M: 15,
    outputPer1M: 75,
    cacheWritePer1M: 18.75,
    cacheReadPer1M: 1.5,
    batchDiscount: 0.5,
    sourceUrl: "https://example.test/anthropic",
    checkedOn: "2026-12-18",
  },
  {
    provider: "google",
    modelId: "fixture-google-mid",
    displayName: "Fixture Google Mid",
    tier: "mid-tier",
    inputPer1M: 2,
    outputPer1M: 6,
    // Intentionally omits cacheReadPer1M and batchDiscount to verify
    // replaced models do not inherit caching/batch from the original model.
    sourceUrl: "https://example.test/google",
    checkedOn: "2026-12-18",
  },
  {
    provider: "groq",
    modelId: "fixture-groq-smallest",
    displayName: "Fixture Groq Smallest",
    tier: "smallest",
    inputPer1M: 0.2,
    outputPer1M: 0.6,
    sourceUrl: "https://example.test/groq",
    checkedOn: "2026-12-18",
  },
];

function makeLine(overrides: Partial<WorkloadLine> = {}): WorkloadLine {
  return {
    id: "line-1",
    label: "Main workload",
    provider: "anthropic",
    modelId: "fixture-anthropic-flagship",
    requestsPerMonth: 1_000,
    avgInputTokens: 1_000,
    avgOutputTokens: 1_000,
    taskType: "chat",
    qualityRequirement: "must stay frontier",
    repeatedPrefixPct: 0,
    waitTolerant24hPct: 0,
    ...overrides,
  };
}

describe("deterministic cost engine", () => {
  test("(a) computes base monthly cost matching hand-computed values", () => {
    // Hand computation for fixture-anthropic-flagship ($15/1M in, $75/1M out):
    // 20,000 requests/mo * 2,500 input tokens = 50,000,000 input tokens = 50M -> 50 * $15 = $750.00
    // 20,000 requests/mo * 500 output tokens = 10,000,000 output tokens = 10M -> 10 * $75 = $750.00
    // Total raw monthly base cost = $750.00 + $750.00 = $1,500.00
    const model = FIXTURE_CATALOG[1]!;
    const raw = computeRawMonthlyCost(20_000, 2_500, 500, model);
    expect(raw).toBeCloseTo(1500, 6);

    // With no caching, no batch, no cheaper flagship? Wait: openai flagship ($10/$30) IS cheaper flagship!
    // Check openai flagship raw cost on same volume:
    // 50M * $10 + 10M * $30 = $500 + $300 = $800.00
    // Then Lever 5 (20% committed capacity): $800 * 0.80 = $640.00
    const result = optimizeLine(
      makeLine({
        requestsPerMonth: 20_000,
        avgInputTokens: 2_500,
        avgOutputTokens: 500,
        qualityRequirement: "must stay frontier",
      }),
      FIXTURE_CATALOG,
    );

    expect(result.currentMonthlyUsd).toBeCloseTo(1500, 6);
    expect(result.resultingModelId).toBe("fixture-openai-flagship");
    expect(result.levers[0]?.savingsUsd).toBeCloseTo(700, 6);
    expect(result.optimizedMonthlyUsd).toBeCloseTo(640, 6);
  });

  test("(b) downgrade respects quality tier boundaries", () => {
    const frontier = optimizeLine(
      makeLine({ qualityRequirement: "must stay frontier" }),
      FIXTURE_CATALOG,
    );
    expect(frontier.resultingModelId).toBe("fixture-openai-flagship");
    expect(frontier.routedEasySharePct).toBe(0);

    const goodEnough = optimizeLine(
      makeLine({ qualityRequirement: "good enough is fine" }),
      FIXTURE_CATALOG,
    );
    // Primary model stays mid-tier (never smallest), while easy split routes 30% to smallest.
    expect(goodEnough.resultingModelId).toBe("fixture-google-mid");
    expect(goodEnough.routedEasyModelId).toBe("fixture-groq-smallest");
    expect(goodEnough.routedEasySharePct).toBe(30);

    const cheapest = optimizeLine(
      makeLine({ qualityRequirement: "cheapest that works" }),
      FIXTURE_CATALOG,
    );
    expect(cheapest.resultingModelId).toBe("fixture-groq-smallest");
  });

  test("(c) replaced model gets zero caching savings from old model, and first-use cache writes are charged", () => {
    // Original model (fixture-anthropic-flagship) HAS cacheReadPer1M ($1.50),
    // but Lever 1 replaces it with fixture-google-mid which has NO cache pricing.
    // Lever 3 must run on the resulting model only -> caching savings must be 0.
    const replaced = optimizeLine(
      makeLine({
        qualityRequirement: "good enough is fine",
        repeatedPrefixPct: 80,
      }),
      FIXTURE_CATALOG,
    );
    const cachingLeverReplaced = replaced.levers.find(
      (l) => l.lever === "caching",
    );
    expect(replaced.resultingModelId).toBe("fixture-google-mid");
    expect(cachingLeverReplaced?.savingsUsd).toBe(0);

    // When staying on a cache-enabled model, first-use write (plus 1% refresh) is charged:
    // Hand computation for 1,000 reqs * 1,000 in ($10/1M) + 0 out, 80% prefix, cacheWrite=$10/1M, cacheRead=$2/1M:
    // Base input = 1M tokens * $10 = $10.00
    // writeRequests = max(1, floor(1000 * 0.01)) = 10; readRequests = 990
    // prefixTokens/req = 800; nonPrefixTokens/req = 200
    // cachedPrefixCost = (10*800/1M)*$10 + (990*800/1M)*$2 = 0.008*10 + 0.792*2 = $0.08 + $1.584 = $1.664
    // nonPrefixCost = (1000*200/1M)*$10 = $2.00
    // Cost after caching = $3.664 -> caching savings = $10.00 - $3.664 = $6.336
    const cached = optimizeLine(
      makeLine({
        provider: "openai",
        modelId: "fixture-openai-flagship",
        requestsPerMonth: 1_000,
        avgInputTokens: 1_000,
        avgOutputTokens: 0,
        qualityRequirement: "must stay frontier",
        repeatedPrefixPct: 80,
      }),
      FIXTURE_CATALOG,
      { applyCommittedCapacity: false },
    );
    const cachingLever = cached.levers.find((l) => l.lever === "caching");
    expect(cachingLever?.savingsUsd).toBeCloseTo(6.336, 6);
    expect(cached.optimizedMonthlyUsd).toBeCloseTo(3.664, 6);

    // Single-request workload with higher cache-write price (Anthropic 1.25x):
    // 1 first-use write costs MORE than uncached input, so caching is skipped ($0 saving).
    const singleReq = optimizeLine(
      makeLine({
        provider: "anthropic",
        modelId: "fixture-anthropic-flagship",
        requestsPerMonth: 1,
        avgInputTokens: 1_000_000,
        avgOutputTokens: 0,
        qualityRequirement: "must stay frontier",
        repeatedPrefixPct: 80,
      }),
      // Filter catalog to only anthropic so Lever 1 does not switch to OpenAI.
      [FIXTURE_CATALOG[1]!],
      { applyCommittedCapacity: false },
    );
    expect(
      singleReq.levers.find((l) => l.lever === "caching")?.savingsUsd,
    ).toBe(0);
    expect(singleReq.optimizedMonthlyUsd).toBeCloseTo(15, 6);
  });

  test("(d) sequential levers never double-count: total savings <= sum of standalone savings and optimised >= 0", () => {
    const workloadLine = makeLine({
      provider: "anthropic",
      modelId: "fixture-anthropic-flagship",
      requestsPerMonth: 500_000,
      avgInputTokens: 2_000,
      avgOutputTokens: 500,
      taskType: "classification/extraction",
      qualityRequirement: "must stay frontier",
      repeatedPrefixPct: 75,
      waitTolerant24hPct: 80,
    });

    const result = optimizeLine(workloadLine, FIXTURE_CATALOG);
    const standalone = computeStandaloneLeverSavings(
      workloadLine,
      FIXTURE_CATALOG,
    );
    const sumOfStandalone = Object.values(standalone).reduce(
      (acc, val) => acc + val,
      0,
    );
    const sumOfSequential = result.levers.reduce(
      (acc, lever) => acc + lever.savingsUsd,
      0,
    );

    expect(result.optimizedMonthlyUsd).toBeGreaterThanOrEqual(0);
    expect(result.monthlySavingsUsd).toBeCloseTo(sumOfSequential, 6);
    expect(result.monthlySavingsUsd).toBeLessThanOrEqual(sumOfStandalone + 1e-9);
    // In fact, sequential savings must be strictly less than naive standalone sum here.
    expect(result.monthlySavingsUsd).toBeLessThan(sumOfStandalone);
  });

  test("(e) handles 0% and 100% batch share and respects per-provider stacking rules", () => {
    const baseInput = makeLine({
      provider: "openai",
      modelId: "fixture-openai-flagship",
      requestsPerMonth: 1_000,
      avgInputTokens: 1_000,
      avgOutputTokens: 1_000,
      qualityRequirement: "must stay frontier",
      repeatedPrefixPct: 80,
    });

    // Base input = $10, Base output = $30 -> $40 total.
    // After Lever 3 caching: input = $3.664 (cachedPrefix=$1.664, nonPrefix=$2.00), output = $30.00 -> $33.664.
    const zeroBatch = optimizeLine(
      { ...baseInput, waitTolerant24hPct: 0 },
      FIXTURE_CATALOG,
      { applyCommittedCapacity: false },
    );
    expect(
      zeroBatch.levers.find((l) => l.lever === "batch")?.savingsUsd,
    ).toBe(0);
    expect(zeroBatch.optimizedMonthlyUsd).toBeCloseTo(33.664, 6);

    // 100% batch, NO stacking (default conservative):
    // nonPrefix ($2.00 * 0.5 = $1.00 saved) + output ($30.00 * 0.5 = $15.00 saved).
    // cachedPrefix ($1.664) is already cheaper than 50% off uncached prefix ($8.00 * 0.5 = $4.00),
    // so prefix batch saving = $0. Total batch saving = $16.00 -> final = $17.664.
    const fullBatchNoStack = optimizeLine(
      { ...baseInput, waitTolerant24hPct: 100 },
      FIXTURE_CATALOG,
      {
        applyCommittedCapacity: false,
        providerBatchCacheStack: { openai: false },
      },
    );
    expect(
      fullBatchNoStack.levers.find((l) => l.lever === "batch")?.savingsUsd,
    ).toBeCloseTo(16, 6);
    expect(fullBatchNoStack.optimizedMonthlyUsd).toBeCloseTo(17.664, 6);

    // 100% batch, WITH stacking enabled:
    // Also gets 50% off cachedPrefix ($1.664 * 0.5 = $0.832), so batch saving = $16.832 -> final = $16.832.
    const fullBatchStacked = optimizeLine(
      { ...baseInput, waitTolerant24hPct: 100 },
      FIXTURE_CATALOG,
      {
        applyCommittedCapacity: false,
        providerBatchCacheStack: { openai: true },
      },
    );
    expect(
      fullBatchStacked.levers.find((l) => l.lever === "batch")?.savingsUsd,
    ).toBeCloseTo(16.832, 6);
    expect(fullBatchStacked.optimizedMonthlyUsd).toBeCloseTo(16.832, 6);
  });

  test("(f) classifies savings < $50/mo honestly without inventing savings and > $1,000/mo as high_savings", () => {
    const lowWorkload = optimizeWorkload(
      {
        lines: [
          makeLine({
            provider: "groq",
            modelId: "fixture-groq-smallest",
            requestsPerMonth: 10_000,
            avgInputTokens: 500,
            avgOutputTokens: 200,
            qualityRequirement: "cheapest that works",
          }),
        ],
      },
      FIXTURE_CATALOG,
    );

    expect(lowWorkload.totalMonthlySavingsUsd).toBeLessThan(50);
    expect(lowWorkload.recommendationTier).toBe("already_efficient");
    expect(lowWorkload.honestAssessment.toLowerCase()).toContain("under $50/mo");

    // Disable committed capacity on an already-cheapest line -> literally $0 savings.
    const zeroSavings = optimizeWorkload(
      {
        lines: [
          makeLine({
            provider: "groq",
            modelId: "fixture-groq-smallest",
            requestsPerMonth: 10_000,
            avgInputTokens: 500,
            avgOutputTokens: 200,
            qualityRequirement: "cheapest that works",
          }),
        ],
      },
      FIXTURE_CATALOG,
      { applyCommittedCapacity: false },
    );
    expect(zeroSavings.totalMonthlySavingsUsd).toBe(0);
    expect(zeroSavings.recommendationTier).toBe("already_efficient");

    const highWorkload = optimizeWorkload(
      {
        lines: [
          makeLine({
            requestsPerMonth: 100_000,
            avgInputTokens: 2_000,
            avgOutputTokens: 1_000,
            qualityRequirement: "cheapest that works",
          }),
        ],
      },
      FIXTURE_CATALOG,
    );
    expect(highWorkload.totalMonthlySavingsUsd).toBeGreaterThan(1000);
    expect(highWorkload.recommendationTier).toBe("high_savings");
    expect(highWorkload.totalAnnualSavingsUsd).toBeCloseTo(
      highWorkload.totalMonthlySavingsUsd * 12,
      6,
    );
  });
});
