import { z } from "zod";

export const ProviderSchema = z.enum([
  "openai",
  "anthropic",
  "google",
  "mistral",
  "deepseek",
  "groq",
  "together",
]);
export type Provider = z.infer<typeof ProviderSchema>;

export const ModelTierSchema = z.enum(["flagship", "mid-tier", "smallest"]);
export type ModelTier = z.infer<typeof ModelTierSchema>;

export const TaskTypeSchema = z.enum([
  "chat",
  "classification/extraction",
  "summarisation",
  "code generation",
  "RAG/Q&A",
  "agentic",
]);
export type TaskType = z.infer<typeof TaskTypeSchema>;

export const QualityRequirementSchema = z.enum([
  "must stay frontier",
  "good enough is fine",
  "cheapest that works",
]);
export type QualityRequirement = z.infer<typeof QualityRequirementSchema>;

// Mirrors Rule 2 catalog schema plus tier so Lever 1 can filter by quality tier
// without embedding any pricing numbers inside engine logic.
export const ModelPricingSchema = z.object({
  provider: ProviderSchema,
  modelId: z.string().min(1),
  displayName: z.string().min(1),
  tier: ModelTierSchema,
  inputPer1M: z.number().finite().nonnegative(),
  outputPer1M: z.number().finite().nonnegative(),
  cacheWritePer1M: z.number().finite().nonnegative().optional(),
  cacheReadPer1M: z.number().finite().nonnegative().optional(),
  batchDiscount: z.number().finite().min(0).max(1).optional(),
  sourceUrl: z.string().min(1),
  checkedOn: z.string().min(1),
});
export type ModelPricing = z.infer<typeof ModelPricingSchema>;

export const WorkloadLineSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1).optional(),
  provider: ProviderSchema,
  modelId: z.string().min(1),
  requestsPerMonth: z.number().finite().nonnegative(),
  avgInputTokens: z.number().finite().nonnegative(),
  avgOutputTokens: z.number().finite().nonnegative(),
  taskType: TaskTypeSchema,
  qualityRequirement: QualityRequirementSchema,
  repeatedPrefixPct: z.number().finite().min(0).max(100),
  waitTolerant24hPct: z.number().finite().min(0).max(100),
});
export type WorkloadLine = z.infer<typeof WorkloadLineSchema>;

export const WorkloadInputSchema = z.object({
  lines: z.array(WorkloadLineSchema).min(1),
});
export type WorkloadInput = z.infer<typeof WorkloadInputSchema>;

export const EngineOptionsSchema = z.object({
  applyCommittedCapacity: z.boolean().default(true),
  providerBatchCacheStack: z.partialRecord(ProviderSchema, z.boolean()).optional(),
});
export type EngineOptions = z.infer<typeof EngineOptionsSchema>;

export const LeverIdSchema = z.enum([
  "downgrade",
  "routing",
  "caching",
  "batch",
  "committed_capacity",
]);
export type LeverId = z.infer<typeof LeverIdSchema>;

export const LeverBreakdownSchema = z.object({
  lever: LeverIdSchema,
  label: z.string().min(1),
  costBeforeUsd: z.number().finite().nonnegative(),
  costAfterUsd: z.number().finite().nonnegative(),
  savingsUsd: z.number().finite().nonnegative(),
  reason: z.string().min(1),
  assumedSplitPct: z.number().finite().min(0).max(100).optional(),
});
export type LeverBreakdown = z.infer<typeof LeverBreakdownSchema>;

export const ModelOptionSchema = z.object({
  provider: ProviderSchema,
  modelId: z.string().min(1),
  displayName: z.string().min(1),
  tier: ModelTierSchema,
  estimatedMonthlyCostUsd: z.number().finite().nonnegative(),
  tradeOff: z.string().min(1),
});
export type ModelOption = z.infer<typeof ModelOptionSchema>;

export const RecommendationTierSchema = z.enum([
  "high_savings",
  "moderate_savings",
  "already_efficient",
]);
export type RecommendationTier = z.infer<typeof RecommendationTierSchema>;

export const LineOptimizationResultSchema = z.object({
  lineId: z.string().min(1),
  label: z.string().min(1).optional(),
  originalModelId: z.string().min(1),
  originalProvider: ProviderSchema,
  resultingModelId: z.string().min(1),
  resultingProvider: ProviderSchema,
  routedEasyModelId: z.string().min(1).optional(),
  routedEasySharePct: z.number().finite().min(0).max(100),
  currentMonthlyUsd: z.number().finite().nonnegative(),
  optimizedMonthlyUsd: z.number().finite().nonnegative(),
  monthlySavingsUsd: z.number().finite().nonnegative(),
  oneSentenceReason: z.string().min(1),
  levers: z.array(LeverBreakdownSchema).length(5),
  topModelOptions: z.array(ModelOptionSchema).max(3),
});
export type LineOptimizationResult = z.infer<typeof LineOptimizationResultSchema>;

export const WorkloadOptimizationResultSchema = z.object({
  totalCurrentMonthlyUsd: z.number().finite().nonnegative(),
  totalOptimizedMonthlyUsd: z.number().finite().nonnegative(),
  totalMonthlySavingsUsd: z.number().finite().nonnegative(),
  totalAnnualSavingsUsd: z.number().finite().nonnegative(),
  savingsPct: z.number().finite().min(0).max(100),
  recommendationTier: RecommendationTierSchema,
  honestAssessment: z.string().min(1),
  committedCapacityAssumed: z.boolean(),
  leverTotals: z.array(
    z.object({
      lever: LeverIdSchema,
      label: z.string().min(1),
      savingsUsd: z.number().finite().nonnegative(),
    }),
  ),
  lines: z.array(LineOptimizationResultSchema),
});
export type WorkloadOptimizationResult = z.infer<
  typeof WorkloadOptimizationResultSchema
>;
