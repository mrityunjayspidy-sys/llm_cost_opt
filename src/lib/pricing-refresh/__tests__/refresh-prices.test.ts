import { describe, expect, test } from "vitest";
import type { ModelPricing } from "@/lib/engine";
import {
  buildPendingPricesReport,
  extractPricesFromPageText,
  findUngroundedPriceFields,
  formatDiffTable,
  htmlToReadableText,
  parsePricingSourcesMarkdown,
} from "@/lib/pricing-refresh";

const FIXTURE_MARKDOWN = `# Pricing Sources

## OpenAI
- gpt-4o: input $5 / output $15 per 1M tokens — https://openai.test/pricing — checked 2026-12-18

## Anthropic
- claude-sonnet: input $3 / output $15 per 1M tokens — https://anthropic.test/pricing — checked 2026-12-18

## Google Gemini

## Hosted Open-Weight (Groq / Together)
- https://groq.com/pricing
- https://www.together.ai/pricing
`;

const FIXTURE_CATALOG: readonly ModelPricing[] = [
  {
    provider: "openai",
    modelId: "fixture-model-stable",
    displayName: "Fixture Stable",
    tier: "flagship",
    inputPer1M: 5,
    outputPer1M: 15,
    cacheReadPer1M: 2.5,
    batchDiscount: 0.5,
    sourceUrl: "https://openai.test/pricing",
    checkedOn: "2026-12-18",
  },
  {
    provider: "openai",
    modelId: "fixture-model-big-jump",
    displayName: "Fixture Big Jump",
    tier: "mid-tier",
    inputPer1M: 1,
    outputPer1M: 2,
    sourceUrl: "https://openai.test/pricing",
    checkedOn: "2026-12-18",
  },
  {
    provider: "openai",
    modelId: "fixture-model-removed",
    displayName: "Fixture Removed",
    tier: "smallest",
    inputPer1M: 0.1,
    outputPer1M: 0.4,
    sourceUrl: "https://openai.test/pricing",
    checkedOn: "2026-12-18",
  },
];

describe("pricing refresh extraction, grounding, and diff logic", () => {
  test("parses provider URLs from PRICING_SOURCES.md markdown without inventing missing sections", () => {
    const sources = parsePricingSourcesMarkdown(FIXTURE_MARKDOWN);
    const byProvider = new Map(sources.map((s) => [s.provider, s.urls]));

    expect(byProvider.get("openai")).toEqual(["https://openai.test/pricing"]);
    expect(byProvider.get("anthropic")).toEqual([
      "https://anthropic.test/pricing",
    ]);
    expect(byProvider.get("google")).toEqual([]);
    expect(byProvider.get("groq")).toEqual(["https://groq.com/pricing"]);
    expect(byProvider.get("together")).toEqual([
      "https://www.together.ai/pricing",
    ]);
  });

  test("strips HTML, validates extracted JSON with Zod, and flags ungrounded hallucinated prices", async () => {
    const fixtureHtml = `
      <html>
        <head><script>console.log("ignore 999")</script></head>
        <body>
          <h1>OpenAI Pricing</h1>
          <p>fixture-model-stable: $5.00 input / $15.00 output, cached $2.50, 50% batch discount.</p>
          <p>fixture-model-big-jump: $2.00 input / $2.00 output.</p>
        </body>
      </html>
    `;
    const readableText = htmlToReadableText(fixtureHtml);
    expect(readableText).not.toContain("ignore 999");

    const extracted = await extractPricesFromPageText(
      readableText,
      "https://openai.test/pricing",
      async () =>
        JSON.stringify({
          models: [
            {
              modelId: "fixture-model-stable",
              inputPer1M: 5,
              outputPer1M: 15,
              cacheReadPer1M: 2.5,
              batchDiscount: 0.5,
            },
            {
              modelId: "fixture-model-hallucinated",
              inputPer1M: 42.75, // not present anywhere in fixtureHtml
              outputPer1M: 99.5, // not present anywhere in fixtureHtml
            },
          ],
        }),
    );

    expect(extracted.models).toHaveLength(2);
    expect(
      findUngroundedPriceFields(extracted.models[0]!, readableText),
    ).toEqual([]);
    const ungrounded = findUngroundedPriceFields(
      extracted.models[1]!,
      readableText,
    );
    expect(ungrounded).toHaveLength(2);
    expect(ungrounded[0]).toContain("42.75");
  });

  test("flags >50% price changes and models missing from fetched page, and prints diff table", () => {
    const pageText =
      "fixture-model-stable $5 $15 cached $2.5; fixture-model-big-jump $1.80 $2.00; fixture-model-new $0.25 $1.00";

    const report = buildPendingPricesReport(
      FIXTURE_CATALOG,
      [
        {
          provider: "openai",
          sourceUrl: "https://openai.test/pricing",
          pageText,
          models: [
            {
              modelId: "fixture-model-stable",
              inputPer1M: 5,
              outputPer1M: 15,
              cacheReadPer1M: 2.5,
              batchDiscount: 0.5,
            },
            {
              modelId: "fixture-model-big-jump",
              inputPer1M: 1.8, // +80% jump (> 50% threshold)
              outputPer1M: 2,
            },
            {
              modelId: "fixture-model-new",
              inputPer1M: 0.25,
              outputPer1M: 1,
            },
          ],
        },
      ],
      [{ provider: "google", reason: "UNVERIFIED: no URL in PRICING_SOURCES.md" }],
      new Date("2026-12-18T10:30:00Z"),
    );

    expect(report.hasFlaggedChanges).toBe(true);

    const stable = report.changes.find(
      (c) => c.modelId === "fixture-model-stable",
    );
    expect(stable?.status).toBe("unchanged");
    expect(stable?.flaggedOver50Pct).toBe(false);

    const bigJump = report.changes.find(
      (c) => c.modelId === "fixture-model-big-jump",
    );
    expect(bigJump?.status).toBe("updated");
    expect(bigJump?.flaggedOver50Pct).toBe(true);
    expect(bigJump?.maxPctChange).toBeCloseTo(0.8, 4);
    expect(bigJump?.flags[0]).toContain("exceeds 50%");

    const removed = report.changes.find(
      (c) => c.modelId === "fixture-model-removed",
    );
    expect(removed?.status).toBe("missing_from_page");
    expect(removed?.flags[0]?.toLowerCase()).toContain("missing");

    const added = report.changes.find(
      (c) => c.modelId === "fixture-model-new",
    );
    expect(added?.status).toBe("new");

    const table = formatDiffTable(report);
    expect(table).toContain("fixture-model-big-jump");
    expect(table).toContain("80.0%");
    expect(table).toContain("https://openai.test/pricing");
  });
});
