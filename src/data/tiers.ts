import { z } from "zod";
import { ModelTierSchema, ProviderSchema, type Provider } from "@/lib/engine";

export const TierVerificationStatusSchema = z.enum(["verified", "UNVERIFIED"]);
export type TierVerificationStatus = z.infer<
  typeof TierVerificationStatusSchema
>;

export const TierPlacementBasisSchema = z.enum([
  "benchmark",
  "provider_doc",
  "JUDGMENT",
  "UNVERIFIED",
]);
export type TierPlacementBasis = z.infer<typeof TierPlacementBasisSchema>;

export const TierPlacementSchema = z.object({
  provider: ProviderSchema,
  modelId: z.string().min(1),
  displayName: z.string().min(1),
  tier: ModelTierSchema,
  verificationStatus: TierVerificationStatusSchema,
  placementBasis: TierPlacementBasisSchema,
  evidenceNote: z.string().min(1),
  sourceUrl: z.string().min(1),
  checkedOn: z.string().min(1),
});
export type TierPlacement = z.infer<typeof TierPlacementSchema>;

const REQUIRED_PROVIDERS: readonly Provider[] = [
  "openai",
  "anthropic",
  "google",
  "mistral",
  "deepseek",
  "groq",
];

// Rule 1 & Rule 3: No model IDs or benchmark tier placements may be written from
// memory. Until official docs/benchmarks are opened in Chrome, every slot is
// marked UNVERIFIED and excluded from verified recommendations.
export const MODEL_TIER_PLACEMENTS: readonly TierPlacement[] =
  REQUIRED_PROVIDERS.flatMap((provider) =>
    (["flagship", "mid-tier", "smallest"] as const).map((tier) => ({
      provider,
      modelId: `${provider}-${tier}-UNVERIFIED`,
      displayName: `${provider.toUpperCase()} ${tier} (UNVERIFIED)`,
      tier,
      verificationStatus: "UNVERIFIED" as const,
      placementBasis: "UNVERIFIED" as const,
      evidenceNote:
        "UNVERIFIED: official provider docs / public benchmark not yet opened in browser.",
      sourceUrl: "UNVERIFIED",
      checkedOn: "UNVERIFIED",
    })),
  );

export function getVerifiedTierPlacements(
  placements: readonly TierPlacement[] = MODEL_TIER_PLACEMENTS,
): readonly TierPlacement[] {
  return placements.filter(
    (p) =>
      p.verificationStatus === "verified" &&
      p.sourceUrl !== "UNVERIFIED" &&
      p.checkedOn !== "UNVERIFIED",
  );
}

export function findTierPlacement(
  provider: Provider,
  modelId: string,
  placements: readonly TierPlacement[] = MODEL_TIER_PLACEMENTS,
): TierPlacement | undefined {
  const normalizedId = modelId.trim().toLowerCase();
  return placements.find(
    (p) =>
      p.provider === provider && p.modelId.toLowerCase() === normalizedId,
  );
}

export function isVerifiedTierPlacement(
  provider: Provider,
  modelId: string,
  placements: readonly TierPlacement[] = MODEL_TIER_PLACEMENTS,
): boolean {
  const placement = findTierPlacement(provider, modelId, placements);
  return (
    placement !== undefined &&
    placement.verificationStatus === "verified" &&
    placement.sourceUrl !== "UNVERIFIED" &&
    placement.checkedOn !== "UNVERIFIED"
  );
}
