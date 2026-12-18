import { z } from "zod";
import {
  ProviderSchema,
  QualityRequirementSchema,
  TaskTypeSchema,
  type WorkloadLine,
} from "@/lib/engine";

export const MAX_INTAKE_CHARS = 1_500;
export const MAX_INTAKE_LINES = 20;
export const MAX_TOKENS_PER_REQUEST = 2_000_000;
export const MAX_REQUESTS_PER_MONTH = 1_000_000_000;

export const IntakeRequestSchema = z.object({
  prompt: z
    .string()
    .trim()
    .min(1, "Please describe your LLM workload.")
    .max(
      MAX_INTAKE_CHARS,
      `Description must be at most ${MAX_INTAKE_CHARS} characters.`,
    ),
});
export type IntakeRequest = z.infer<typeof IntakeRequestSchema>;

export const FieldSourceSchema = z.enum(["stated", "inferred"]);
export type FieldSource = z.infer<typeof FieldSourceSchema>;

export const IntakeFieldSourcesSchema = z.object({
  provider: FieldSourceSchema,
  modelId: FieldSourceSchema,
  requestsPerMonth: FieldSourceSchema,
  avgInputTokens: FieldSourceSchema,
  avgOutputTokens: FieldSourceSchema,
  taskType: FieldSourceSchema,
  qualityRequirement: FieldSourceSchema,
  repeatedPrefixShare: FieldSourceSchema,
  waitTolerant24hShare: FieldSourceSchema,
});
export type IntakeFieldSources = z.infer<typeof IntakeFieldSourcesSchema>;

export const RawIntakeLineSchema = z.object({
  label: z.string().trim().min(1).max(120),
  provider: ProviderSchema,
  modelId: z.string().trim().min(1).max(120),
  requestsPerMonth: z.number().int().min(1).max(MAX_REQUESTS_PER_MONTH),
  avgInputTokens: z.number().int().min(1).max(MAX_TOKENS_PER_REQUEST),
  avgOutputTokens: z.number().int().min(1).max(MAX_TOKENS_PER_REQUEST),
  taskType: TaskTypeSchema,
  qualityRequirement: QualityRequirementSchema,
  repeatedPrefixShare: z.number().finite().min(0).max(1),
  waitTolerant24hShare: z.number().finite().min(0).max(1),
  fieldSources: IntakeFieldSourcesSchema,
});
export type RawIntakeLine = z.infer<typeof RawIntakeLineSchema>;

export const RawIntakeResponseSchema = z.object({
  lines: z.array(RawIntakeLineSchema).min(1).max(MAX_INTAKE_LINES),
});
export type RawIntakeResponse = z.infer<typeof RawIntakeResponseSchema>;

export const ModelStatusSchema = z.enum(["known", "unknown"]);
export type ModelStatus = z.infer<typeof ModelStatusSchema>;

export const ValidatedIntakeLineSchema = RawIntakeLineSchema.extend({
  id: z.string().min(1),
  modelStatus: ModelStatusSchema,
  modelWarning: z.string().optional(),
});
export type ValidatedIntakeLine = z.infer<typeof ValidatedIntakeLineSchema>;

export const IntakeFallbackResponseSchema = z.object({
  fallback: z.literal(true),
  reason: z.string().min(1),
});

export const IntakeSuccessResponseSchema = z.object({
  fallback: z.literal(false),
  lines: z.array(ValidatedIntakeLineSchema).min(1),
  modelCatalogEmpty: z.boolean(),
});

export const IntakeApiResponseSchema = z.discriminatedUnion("fallback", [
  IntakeSuccessResponseSchema,
  IntakeFallbackResponseSchema,
]);
export type IntakeApiResponse = z.infer<typeof IntakeApiResponseSchema>;

/** Converts a validated intake line (0-1 shares) into an engine WorkloadLine (0-100 percentages). */
export function intakeLineToWorkloadLine(
  line: ValidatedIntakeLine,
): WorkloadLine {
  return {
    id: line.id,
    label: line.label,
    provider: line.provider,
    modelId: line.modelId,
    requestsPerMonth: line.requestsPerMonth,
    avgInputTokens: line.avgInputTokens,
    avgOutputTokens: line.avgOutputTokens,
    taskType: line.taskType,
    qualityRequirement: line.qualityRequirement,
    repeatedPrefixPct: Math.round(line.repeatedPrefixShare * 10000) / 100,
    waitTolerant24hPct: Math.round(line.waitTolerant24hShare * 10000) / 100,
  };
}
