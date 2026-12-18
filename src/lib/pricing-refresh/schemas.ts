import { z } from "zod";
import { ProviderSchema } from "@/lib/engine";

export const ExtractedModelPriceSchema = z.object({
  modelId: z.string().trim().min(1),
  inputPer1M: z.number().finite().nonnegative(),
  outputPer1M: z.number().finite().nonnegative(),
  cacheReadPer1M: z.number().finite().nonnegative().optional(),
  cacheWritePer1M: z.number().finite().nonnegative().optional(),
  batchDiscount: z.number().finite().min(0).max(1).optional(),
});
export type ExtractedModelPrice = z.infer<typeof ExtractedModelPriceSchema>;

export const ExtractedPricingPageSchema = z.object({
  models: z.array(ExtractedModelPriceSchema),
});
export type ExtractedPricingPage = z.infer<typeof ExtractedPricingPageSchema>;

export const ProviderSourceSchema = z.object({
  provider: ProviderSchema,
  sectionTitle: z.string().min(1),
  urls: z.array(z.string().url()),
});
export type ProviderSource = z.infer<typeof ProviderSourceSchema>;

export const DiffStatusSchema = z.enum([
  "unchanged",
  "updated",
  "new",
  "missing_from_page",
]);
export type DiffStatus = z.infer<typeof DiffStatusSchema>;

export const PriceSnapshotSchema = z.object({
  inputPer1M: z.number().finite().nonnegative(),
  outputPer1M: z.number().finite().nonnegative(),
  cacheReadPer1M: z.number().finite().nonnegative().optional(),
  cacheWritePer1M: z.number().finite().nonnegative().optional(),
  batchDiscount: z.number().finite().min(0).max(1).optional(),
});
export type PriceSnapshot = z.infer<typeof PriceSnapshotSchema>;

export const PriceDiffEntrySchema = z.object({
  provider: ProviderSchema,
  modelId: z.string().min(1),
  status: DiffStatusSchema,
  oldPrice: PriceSnapshotSchema.optional(),
  newPrice: PriceSnapshotSchema.optional(),
  maxPctChange: z.number().finite().nonnegative().nullable(),
  flaggedOver50Pct: z.boolean(),
  flags: z.array(z.string()),
  sourceUrl: z.string().min(1),
});
export type PriceDiffEntry = z.infer<typeof PriceDiffEntrySchema>;

export const PendingPricesFileSchema = z.object({
  generatedAt: z.string().datetime(),
  sourcesChecked: z.array(
    z.object({
      provider: ProviderSchema,
      sourceUrl: z.string().url(),
      extractedCount: z.number().int().nonnegative(),
    }),
  ),
  unverifiedProviders: z.array(
    z.object({
      provider: ProviderSchema,
      reason: z.string().min(1),
    }),
  ),
  hasFlaggedChanges: z.boolean(),
  changes: z.array(PriceDiffEntrySchema),
});
export type PendingPricesFile = z.infer<typeof PendingPricesFileSchema>;
