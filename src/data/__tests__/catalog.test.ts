import { describe, expect, test } from "vitest";
import {
  MODEL_CATALOG,
  partitionCatalog,
  RAW_MODEL_CATALOG,
  UNVERIFIED_MODELS,
  type RawCatalogModel,
} from "@/data/models";
import {
  MODEL_TIER_PLACEMENTS,
  type TierPlacement,
} from "@/data/tiers";

describe("Component 2: models.ts and tiers.ts verification gating", () => {
  test("covers all 6 providers x 3 tiers in raw catalog and excludes UNVERIFIED entries safely", () => {
    expect(RAW_MODEL_CATALOG).toHaveLength(18);
    expect(MODEL_TIER_PLACEMENTS).toHaveLength(18);
    // Until official pricing pages are opened in Chrome, all 18 slots are UNVERIFIED.
    expect(MODEL_CATALOG).toHaveLength(0);
    expect(UNVERIFIED_MODELS).toHaveLength(18);
    expect(UNVERIFIED_MODELS[0]?.reason).toContain("UNVERIFIED");
  });

  test("includes verified entries with verified tiers while omitting UNVERIFIED optional cache/batch fields", () => {
    const tiers: readonly TierPlacement[] = [
      {
        provider: "openai",
        modelId: "fixture-verified-model",
        displayName: "Fixture Verified Model",
        tier: "flagship",
        verificationStatus: "verified",
        placementBasis: "provider_doc",
        evidenceNote: "Fixture verified placement",
        sourceUrl: "https://example.test/models",
        checkedOn: "2026-12-18",
      },
    ];

    const raw: readonly RawCatalogModel[] = [
      {
        provider: "openai",
        modelId: "fixture-verified-model",
        displayName: "Fixture Verified Model",
        tier: "flagship",
        inputPer1M: 5,
        outputPer1M: 15,
        cacheReadPer1M: "UNVERIFIED",
        batchDiscount: "UNVERIFIED",
        sourceUrl: "https://example.test/pricing",
        checkedOn: "2026-12-18",
      },
      {
        provider: "anthropic",
        modelId: "fixture-unverified-price",
        displayName: "Fixture Unverified Price",
        tier: "mid-tier",
        inputPer1M: "UNVERIFIED",
        outputPer1M: "UNVERIFIED",
        sourceUrl: "UNVERIFIED",
        checkedOn: "UNVERIFIED",
      },
      {
        provider: "google",
        modelId: "fixture-missing-tier",
        displayName: "Fixture Missing Tier",
        tier: "smallest",
        inputPer1M: 0.1,
        outputPer1M: 0.4,
        sourceUrl: "https://example.test/pricing",
        checkedOn: "2026-12-18",
      },
    ];

    const result = partitionCatalog(raw, tiers);
    expect(result.verified).toHaveLength(1);
    expect(result.verified[0]?.modelId).toBe("fixture-verified-model");
    expect(result.verified[0]?.cacheReadPer1M).toBeUndefined();
    expect(result.verified[0]?.batchDiscount).toBeUndefined();

    expect(result.excluded).toHaveLength(2);
    expect(result.excluded[0]?.reason).toContain("UNVERIFIED pricing");
    expect(result.excluded[1]?.reason).toContain("UNVERIFIED tier placement");
  });
});
