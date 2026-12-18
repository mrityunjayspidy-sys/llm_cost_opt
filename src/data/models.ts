import { z } from "zod";
import {
  ModelPricingSchema,
  ModelTierSchema,
  ProviderSchema,
  type ModelPricing,
  type Provider,
} from "@/lib/engine";
import {
  isVerifiedTierPlacement,
  MODEL_TIER_PLACEMENTS,
  type TierPlacement,
} from "./tiers";

export const UnverifiedLiteralSchema = z.literal("UNVERIFIED");

export const RawCatalogModelSchema = z.object({
  provider: ProviderSchema,
  modelId: z.string().min(1),
  displayName: z.string().min(1),
  tier: ModelTierSchema,
  inputPer1M: z.union([
    z.number().finite().nonnegative(),
    UnverifiedLiteralSchema,
  ]),
  outputPer1M: z.union([
    z.number().finite().nonnegative(),
    UnverifiedLiteralSchema,
  ]),
  cacheWritePer1M: z
    .union([z.number().finite().nonnegative(), UnverifiedLiteralSchema])
    .optional(),
  cacheReadPer1M: z
    .union([z.number().finite().nonnegative(), UnverifiedLiteralSchema])
    .optional(),
  batchDiscount: z
    .union([z.number().finite().min(0).max(1), UnverifiedLiteralSchema])
    .optional(),
  sourceUrl: z.string().min(1),
  checkedOn: z.string().min(1),
});
export type RawCatalogModel = z.infer<typeof RawCatalogModelSchema>;

export interface ExcludedCatalogModel {
  readonly raw: RawCatalogModel;
  readonly reason: string;
}

// Rule 1 & Rule 2: Every price lives in this single file. Until official
// pricing pages are opened in Chrome, all 18 provider×tier entries are marked
// UNVERIFIED and excluded from MODEL_CATALOG so no guessed price enters the engine.
export const RAW_MODEL_CATALOG: readonly RawCatalogModel[] =
  MODEL_TIER_PLACEMENTS.map((slot) => ({
    provider: slot.provider,
    modelId: slot.modelId,
    displayName: slot.displayName,
    tier: slot.tier,
    inputPer1M: "UNVERIFIED",
    outputPer1M: "UNVERIFIED",
    cacheWritePer1M: "UNVERIFIED",
    cacheReadPer1M: "UNVERIFIED",
    batchDiscount: "UNVERIFIED",
    sourceUrl: "UNVERIFIED",
    checkedOn: "UNVERIFIED",
  }));

/**
 * Separates verified models from UNVERIFIED entries. Any entry missing verified
 * input/output pricing, sourceUrl, checkedOn, or a verified tier placement is
 * excluded from recommendations without throwing.
 */
export function partitionCatalog(
  rawEntries: readonly RawCatalogModel[] = RAW_MODEL_CATALOG,
  tierPlacements: readonly TierPlacement[] = MODEL_TIER_PLACEMENTS,
): {
  verified: readonly ModelPricing[];
  excluded: readonly ExcludedCatalogModel[];
} {
  const verified: ModelPricing[] = [];
  const excluded: ExcludedCatalogModel[] = [];

  for (const entry of rawEntries) {
    if (
      entry.inputPer1M === "UNVERIFIED" ||
      entry.outputPer1M === "UNVERIFIED" ||
      entry.sourceUrl === "UNVERIFIED" ||
      entry.checkedOn === "UNVERIFIED"
    ) {
      excluded.push({
        raw: entry,
        reason: `UNVERIFIED pricing or source metadata for ${entry.provider}/${entry.modelId}; excluded from recommendations.`,
      });
      continue;
    }

    if (
      !isVerifiedTierPlacement(entry.provider, entry.modelId, tierPlacements)
    ) {
      excluded.push({
        raw: entry,
        reason: `UNVERIFIED tier placement for ${entry.provider}/${entry.modelId} in src/data/tiers.ts; excluded from recommendations.`,
      });
      continue;
    }

    // Optional cache/batch fields marked UNVERIFIED are omitted rather than guessed.
    const candidate = ModelPricingSchema.safeParse({
      provider: entry.provider,
      modelId: entry.modelId,
      displayName: entry.displayName,
      tier: entry.tier,
      inputPer1M: entry.inputPer1M,
      outputPer1M: entry.outputPer1M,
      cacheWritePer1M:
        typeof entry.cacheWritePer1M === "number"
          ? entry.cacheWritePer1M
          : undefined,
      cacheReadPer1M:
        typeof entry.cacheReadPer1M === "number"
          ? entry.cacheReadPer1M
          : undefined,
      batchDiscount:
        typeof entry.batchDiscount === "number"
          ? entry.batchDiscount
          : undefined,
      sourceUrl: entry.sourceUrl,
      checkedOn: entry.checkedOn,
    });

    if (!candidate.success) {
      excluded.push({
        raw: entry,
        reason: `Invalid catalog entry for ${entry.provider}/${entry.modelId}: ${candidate.error.issues[0]?.message ?? "validation failed"}.`,
      });
      continue;
    }

    verified.push(candidate.data);
  }

  return { verified, excluded };
}

const partitioned = partitionCatalog(RAW_MODEL_CATALOG, MODEL_TIER_PLACEMENTS);

// Only verified models are exposed to the deterministic engine & intake check.
export const MODEL_CATALOG: readonly ModelPricing[] = partitioned.verified;
export const UNVERIFIED_MODELS: readonly ExcludedCatalogModel[] =
  partitioned.excluded;

export function findModelInCatalog(
  modelId: string,
  provider?: Provider,
  catalog: readonly ModelPricing[] = MODEL_CATALOG,
): ModelPricing | undefined {
  const normalizedId = modelId.trim().toLowerCase();
  return catalog.find((entry) => {
    const idMatches = entry.modelId.toLowerCase() === normalizedId;
    if (!idMatches) {
      return false;
    }
    return provider ? entry.provider === provider : true;
  });
}

export function isKnownModelInCatalog(
  modelId: string,
  provider?: Provider,
  catalog: readonly ModelPricing[] = MODEL_CATALOG,
): boolean {
  return findModelInCatalog(modelId, provider, catalog) !== undefined;
}
