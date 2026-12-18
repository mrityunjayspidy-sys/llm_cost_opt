import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { MODEL_CATALOG } from "../src/data/models";
import type { Provider } from "../src/lib/engine";
import {
  buildPendingPricesReport,
  createGeminiPriceExtractionCaller,
  extractPricesFromPageText,
  formatDiffTable,
  htmlToReadableText,
  parsePricingSourcesMarkdown,
  type ExtractedProviderPayload,
} from "../src/lib/pricing-refresh";

async function fetchPageText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "llm-cost-opt-price-refresh/1.0",
    },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }
  const html = await response.text();
  return htmlToReadableText(html);
}

async function main(): Promise<void> {
  const apiKey =
    process.env.LLM_INTAKE_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Missing LLM_INTAKE_API_KEY / GEMINI_API_KEY in environment.",
    );
  }

  const root = process.cwd();
  const pricingSourcesPath = resolve(root, "PRICING_SOURCES.md");
  const pendingOutPath = resolve(root, "prices.pending.json");

  const markdown = await readFile(pricingSourcesPath, "utf8");
  const sources = parsePricingSourcesMarkdown(markdown);
  const caller = createGeminiPriceExtractionCaller(apiKey);

  const extractedProviders: ExtractedProviderPayload[] = [];
  const unverifiedProviders: Array<{ provider: Provider; reason: string }> = [];

  for (const source of sources) {
    const primaryUrl = source.urls[0];
    if (!primaryUrl) {
      unverifiedProviders.push({
        provider: source.provider,
        reason: `UNVERIFIED: no official pricing URL found under "## ${source.sectionTitle}" in PRICING_SOURCES.md`,
      });
      continue;
    }

    const pageText = await fetchPageText(primaryUrl);
    const extracted = await extractPricesFromPageText(
      pageText,
      primaryUrl,
      caller,
    );
    extractedProviders.push({
      provider: source.provider,
      sourceUrl: primaryUrl,
      pageText,
      models: extracted.models,
    });
  }

  // Never overwrite src/data/models.ts; write candidate diff to prices.pending.json only.
  const report = buildPendingPricesReport(
    MODEL_CATALOG,
    extractedProviders,
    unverifiedProviders,
  );
  await writeFile(
    pendingOutPath,
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );

  console.log(formatDiffTable(report));
  if (report.unverifiedProviders.length > 0) {
    console.warn("\nUnverified providers skipped:");
    for (const item of report.unverifiedProviders) {
      console.warn(`- ${item.provider}: ${item.reason}`);
    }
  }
  if (report.hasFlaggedChanges) {
    console.warn(
      "\nFlagged changes (>50%, missing models, or ungrounded values) require manual review in prices.pending.json.",
    );
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : "refresh-prices failed",
  );
  process.exitCode = 1;
});
