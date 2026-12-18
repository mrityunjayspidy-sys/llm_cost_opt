import type { ModelPricing, Provider } from "@/lib/engine";
import { findUngroundedPriceFields } from "./extract";
import type {
  ExtractedModelPrice,
  PendingPricesFile,
  PriceDiffEntry,
  PriceSnapshot,
} from "./schemas";

export const PRICE_CHANGE_ALERT_THRESHOLD = 0.5;

export interface ExtractedProviderPayload {
  provider: Provider;
  sourceUrl: string;
  pageText: string;
  models: readonly ExtractedModelPrice[];
}

function toSnapshot(
  item: Pick<
    ModelPricing | ExtractedModelPrice,
    | "inputPer1M"
    | "outputPer1M"
    | "cacheReadPer1M"
    | "cacheWritePer1M"
    | "batchDiscount"
  >,
): PriceSnapshot {
  return {
    inputPer1M: item.inputPer1M,
    outputPer1M: item.outputPer1M,
    cacheReadPer1M: item.cacheReadPer1M,
    cacheWritePer1M: item.cacheWritePer1M,
    batchDiscount: item.batchDiscount,
  };
}

function computeFieldPctChange(oldVal?: number, newVal?: number): number | null {
  if (oldVal === undefined && newVal === undefined) {
    return null;
  }
  if (oldVal === undefined || newVal === undefined) {
    return oldVal === newVal ? 0 : 1;
  }
  if (oldVal === newVal) {
    return 0;
  }
  if (oldVal === 0) {
    return newVal > 0 ? Infinity : 0;
  }
  return Math.abs(newVal - oldVal) / oldVal;
}

function computeMaxPctChange(
  oldPrice: PriceSnapshot,
  newPrice: PriceSnapshot,
): number {
  const diffs = [
    computeFieldPctChange(oldPrice.inputPer1M, newPrice.inputPer1M),
    computeFieldPctChange(oldPrice.outputPer1M, newPrice.outputPer1M),
    computeFieldPctChange(oldPrice.cacheReadPer1M, newPrice.cacheReadPer1M),
    computeFieldPctChange(oldPrice.cacheWritePer1M, newPrice.cacheWritePer1M),
    computeFieldPctChange(oldPrice.batchDiscount, newPrice.batchDiscount),
  ].filter((d): d is number => d !== null);

  if (diffs.length === 0) {
    return 0;
  }
  return Math.max(...diffs);
}

/**
 * Compares `currentCatalog` (`src/data/models.ts`) against fetched provider pages.
 * Flags any price change > 50%, any catalog model missing from its provider's page,
 * and any extracted price not found verbatim in the fetched page text.
 */
export function buildPendingPricesReport(
  currentCatalog: readonly ModelPricing[],
  extractedProviders: readonly ExtractedProviderPayload[],
  unverifiedProviders: ReadonlyArray<{ provider: Provider; reason: string }>,
  generatedAt: Date = new Date(),
): PendingPricesFile {
  const changes: PriceDiffEntry[] = [];
  const byProvider = new Map<Provider, ExtractedProviderPayload>();

  for (const payload of extractedProviders) {
    byProvider.set(payload.provider, payload);
  }

  for (const existing of currentCatalog) {
    const providerPayload = byProvider.get(existing.provider);
    if (!providerPayload) {
      continue;
    }

    const match = providerPayload.models.find(
      (m) => m.modelId.toLowerCase() === existing.modelId.toLowerCase(),
    );

    if (!match) {
      changes.push({
        provider: existing.provider,
        modelId: existing.modelId,
        status: "missing_from_page",
        oldPrice: toSnapshot(existing),
        maxPctChange: null,
        flaggedOver50Pct: false,
        flags: ["Model missing from fetched pricing page"],
        sourceUrl: providerPayload.sourceUrl,
      });
      continue;
    }

    const oldPrice = toSnapshot(existing);
    const newPrice = toSnapshot(match);
    const maxPctChange = computeMaxPctChange(oldPrice, newPrice);
    const flaggedOver50Pct = maxPctChange > PRICE_CHANGE_ALERT_THRESHOLD;
    const flags: string[] = [];

    if (flaggedOver50Pct) {
      const pctText = Number.isFinite(maxPctChange)
        ? `${(maxPctChange * 100).toFixed(1)}%`
        : ">100%";
      flags.push(`Price change exceeds 50% (${pctText})`);
    }
    flags.push(...findUngroundedPriceFields(match, providerPayload.pageText));

    const unchanged =
      oldPrice.inputPer1M === newPrice.inputPer1M &&
      oldPrice.outputPer1M === newPrice.outputPer1M &&
      oldPrice.cacheReadPer1M === newPrice.cacheReadPer1M &&
      oldPrice.cacheWritePer1M === newPrice.cacheWritePer1M &&
      oldPrice.batchDiscount === newPrice.batchDiscount;

    changes.push({
      provider: existing.provider,
      modelId: existing.modelId,
      status: unchanged ? "unchanged" : "updated",
      oldPrice,
      newPrice,
      maxPctChange: Number.isFinite(maxPctChange) ? maxPctChange : 9.99,
      flaggedOver50Pct,
      flags,
      sourceUrl: providerPayload.sourceUrl,
    });
  }

  for (const payload of extractedProviders) {
    for (const extracted of payload.models) {
      const alreadyInCatalog = currentCatalog.some(
        (c) =>
          c.provider === payload.provider &&
          c.modelId.toLowerCase() === extracted.modelId.toLowerCase(),
      );
      if (alreadyInCatalog) {
        continue;
      }

      const flags = findUngroundedPriceFields(extracted, payload.pageText);
      changes.push({
        provider: payload.provider,
        modelId: extracted.modelId,
        status: "new",
        newPrice: toSnapshot(extracted),
        maxPctChange: null,
        flaggedOver50Pct: false,
        flags,
        sourceUrl: payload.sourceUrl,
      });
    }
  }

  const hasFlaggedChanges = changes.some(
    (c) =>
      c.flaggedOver50Pct ||
      c.status === "missing_from_page" ||
      c.flags.length > 0,
  );

  return {
    generatedAt: generatedAt.toISOString(),
    sourcesChecked: extractedProviders.map((p) => ({
      provider: p.provider,
      sourceUrl: p.sourceUrl,
      extractedCount: p.models.length,
    })),
    unverifiedProviders: [...unverifiedProviders],
    hasFlaggedChanges,
    changes,
  };
}

function formatPricePair(snap?: PriceSnapshot): string {
  if (!snap) {
    return "—";
  }
  return `$${snap.inputPer1M}/$${snap.outputPer1M}`;
}

export function formatDiffTable(report: PendingPricesFile): string {
  if (report.changes.length === 0) {
    return "No catalog comparisons generated (check unverifiedProviders in prices.pending.json).";
  }

  const header =
    "Provider | Model | Status | Old -> New (in/out per 1M) | Max % Change | Flags | Source URL";
  const divider =
    "--- | --- | --- | --- | --- | --- | ---";
  const rows = report.changes.map((c) => {
    const pct =
      c.maxPctChange === null ? "—" : `${(c.maxPctChange * 100).toFixed(1)}%`;
    const flagText = c.flags.length > 0 ? c.flags.join("; ") : "OK";
    return `${c.provider} | ${c.modelId} | ${c.status} | ${formatPricePair(c.oldPrice)} -> ${formatPricePair(c.newPrice)} | ${pct} | ${flagText} | ${c.sourceUrl}`;
  });

  return [header, divider, ...rows].join("\n");
}
