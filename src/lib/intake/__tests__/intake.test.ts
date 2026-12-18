import { beforeEach, describe, expect, test } from "vitest";
import type { ModelPricing } from "@/lib/engine";
import {
  handleIntakePost,
  INTAKE_JSON_SCHEMA,
  intakeLineToWorkloadLine,
  MAX_INTAKE_CHARS,
  parseAndValidateIntakeJson,
  resetLocalIntakeGuardForTests,
} from "@/lib/intake";

const TEST_CATALOG: readonly ModelPricing[] = [
  {
    provider: "openai",
    modelId: "test-gpt-4o",
    displayName: "Test GPT-4o",
    tier: "flagship",
    inputPer1M: 5,
    outputPer1M: 15,
    sourceUrl: "https://example.test/openai",
    checkedOn: "2026-12-18",
  },
];

const TEST_INPUT =
  "We run a support bot on GPT-4-class models, about 40k chats a month, long system prompt, and a nightly job that tags 200k tickets.";

function makeRequest(body: unknown, ip = "203.0.113.10"): Request {
  return new Request("http://localhost:3000/api/intake", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/intake validation and fallback", () => {
  beforeEach(() => {
    resetLocalIntakeGuardForTests();
  });

  test("returns { fallback: true } on malformed JSON from LLM", async () => {
    const res = await handleIntakePost(makeRequest({ prompt: TEST_INPUT }), {
      llmCaller: async () => "{ invalid json: [",
      catalog: TEST_CATALOG,
    });

    expect(res.status).toBe(200);
    expect(res.body.fallback).toBe(true);
    if (res.body.fallback) {
      expect(res.body.reason.toLowerCase()).toContain("malformed json");
    }
  });

  test("returns { fallback: true } on out-of-range values (shares > 1, non-positive tokens)", async () => {
    const outOfRangePayload = JSON.stringify({
      lines: [
        {
          label: "Support bot",
          provider: "openai",
          modelId: "test-gpt-4o",
          requestsPerMonth: 40_000,
          avgInputTokens: 0, // invalid: must be positive int >= 1
          avgOutputTokens: 300,
          taskType: "chat",
          qualityRequirement: "good enough is fine",
          repeatedPrefixShare: 1.5, // invalid: must be 0..1
          waitTolerant24hShare: 0,
          fieldSources: {
            provider: "stated",
            modelId: "inferred",
            requestsPerMonth: "stated",
            avgInputTokens: "inferred",
            avgOutputTokens: "inferred",
            taskType: "stated",
            qualityRequirement: "inferred",
            repeatedPrefixShare: "inferred",
            waitTolerant24hShare: "inferred",
          },
        },
      ],
    });

    const res = await handleIntakePost(makeRequest({ prompt: TEST_INPUT }), {
      llmCaller: async () => outOfRangePayload,
      catalog: TEST_CATALOG,
    });

    expect(res.status).toBe(200);
    expect(res.body.fallback).toBe(true);
    if (res.body.fallback) {
      expect(res.body.reason.toLowerCase()).toContain("validation");
    }
  });

  test("flags unknown models against models.ts catalog while keeping valid lines editable", async () => {
    const payload = JSON.stringify({
      lines: [
        {
          label: "Support bot",
          provider: "openai",
          modelId: "test-gpt-4o",
          requestsPerMonth: 40_000,
          avgInputTokens: 2_500,
          avgOutputTokens: 350,
          taskType: "chat",
          qualityRequirement: "must stay frontier",
          repeatedPrefixShare: 0.65,
          waitTolerant24hShare: 0,
          fieldSources: {
            provider: "stated",
            modelId: "inferred",
            requestsPerMonth: "stated",
            avgInputTokens: "inferred",
            avgOutputTokens: "inferred",
            taskType: "stated",
            qualityRequirement: "inferred",
            repeatedPrefixShare: "inferred",
            waitTolerant24hShare: "inferred",
          },
        },
        {
          label: "Nightly ticket tagging",
          provider: "openai",
          modelId: "nonexistent-model-id",
          requestsPerMonth: 200_000,
          avgInputTokens: 800,
          avgOutputTokens: 40,
          taskType: "classification/extraction",
          qualityRequirement: "cheapest that works",
          repeatedPrefixShare: 0.3,
          waitTolerant24hShare: 1,
          fieldSources: {
            provider: "inferred",
            modelId: "inferred",
            requestsPerMonth: "stated",
            avgInputTokens: "inferred",
            avgOutputTokens: "inferred",
            taskType: "stated",
            qualityRequirement: "inferred",
            repeatedPrefixShare: "inferred",
            waitTolerant24hShare: "inferred",
          },
        },
      ],
    });

    const res = await handleIntakePost(makeRequest({ prompt: TEST_INPUT }), {
      llmCaller: async () => payload,
      catalog: TEST_CATALOG,
    });

    expect(res.status).toBe(200);
    expect(res.body.fallback).toBe(false);
    if (!res.body.fallback) {
      expect(res.body.lines).toHaveLength(2);
      expect(res.body.lines[0]?.modelStatus).toBe("known");
      expect(res.body.lines[1]?.modelStatus).toBe("unknown");
      expect(res.body.lines[1]?.modelWarning).toContain("nonexistent-model-id");
      expect(res.body.lines[0]?.fieldSources.requestsPerMonth).toBe("stated");
      expect(res.body.lines[0]?.fieldSources.avgInputTokens).toBe("inferred");

      const converted = intakeLineToWorkloadLine(res.body.lines[0]!);
      expect(converted.repeatedPrefixPct).toBe(65);
    }
  });

  test("rejects inputs longer than 1,500 chars with 400 fallback", async () => {
    const tooLong = "x".repeat(MAX_INTAKE_CHARS + 1);
    const res = await handleIntakePost(makeRequest({ prompt: tooLong }));
    expect(res.status).toBe(400);
    expect(res.body.fallback).toBe(true);
  });

  test("returns { fallback: true, reason } when daily spend cap or IP rate limit is exceeded", async () => {
    const capRes = await handleIntakePost(makeRequest({ prompt: TEST_INPUT }), {
      guard: {
        limitIp: async () => ({ success: true }),
        reserveDailySpend: async () => ({ allowed: false, totalUsd: 5 }),
      },
    });
    expect(capRes.status).toBe(200);
    expect(capRes.body.fallback).toBe(true);
    if (capRes.body.fallback) {
      expect(capRes.body.reason).toContain("$5.00/day");
    }

    const rateRes = await handleIntakePost(makeRequest({ prompt: TEST_INPUT }), {
      guard: {
        limitIp: async () => ({ success: false }),
        reserveDailySpend: async () => ({ allowed: true, totalUsd: 0.01 }),
      },
    });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.fallback).toBe(true);
  });

  test("returns { fallback: true } on timeout and exports clean Gemini JSON schema", async () => {
    expect(INTAKE_JSON_SCHEMA).not.toHaveProperty("$schema");

    const timeoutRes = await handleIntakePost(
      makeRequest({ prompt: TEST_INPUT }),
      {
        timeoutMs: 20,
        llmCaller: async (_prompt, signal) =>
          await new Promise<string>((_resolve, reject) => {
            signal.addEventListener("abort", () =>
              reject(new DOMException("Aborted", "AbortError")),
            );
          }),
      },
    );

    expect(timeoutRes.status).toBe(200);
    expect(timeoutRes.body.fallback).toBe(true);
    if (timeoutRes.body.fallback) {
      expect(timeoutRes.body.reason.toLowerCase()).toContain("timed out");
    }

    const directParse = parseAndValidateIntakeJson("not json");
    expect(directParse.ok).toBe(false);
  });
});
