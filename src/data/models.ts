import type { ModelPricing, Provider } from "@/lib/engine";

// STUB: UNVERIFIED — populated after opening official provider pricing pages in Chrome (Rule 1).
// Do not add guessed prices or model IDs here. Verified entries must use the exact Rule 2 shape.
export const MODEL_CATALOG: readonly ModelPricing[] = [];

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
