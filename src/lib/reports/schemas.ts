import { z } from "zod";
import {
  WorkloadInputSchema,
  WorkloadOptimizationResultSchema,
} from "@/lib/engine";

export const SpendBandSchema = z.enum([
  "<$500/mo",
  "$500-$5k/mo",
  "$5k-$25k/mo",
  "$25k+/mo",
]);
export type SpendBand = z.infer<typeof SpendBandSchema>;

// Explicitly excludes email, company, role, and spendBand so /r/[id] never contains PII.
export const PublicReportSchema = z.object({
  id: z.string().uuid(),
  createdAt: z.string().datetime(),
  workload: WorkloadInputSchema,
  result: WorkloadOptimizationResultSchema,
});
export type PublicReport = z.infer<typeof PublicReportSchema>;

export const CreateReportRequestSchema = z.object({
  workload: WorkloadInputSchema,
  result: WorkloadOptimizationResultSchema,
});
export type CreateReportRequest = z.infer<typeof CreateReportRequestSchema>;

export const LeadCaptureRequestSchema = z.object({
  reportId: z.string().uuid().optional(),
  email: z.string().trim().email("Please enter a valid work or personal email."),
  company: z.string().trim().max(120).optional(),
  role: z.string().trim().max(120).optional(),
  spendBand: SpendBandSchema.optional(),
  signupType: z.enum(["report", "price_drop_alert"]).default("report"),
  workload: WorkloadInputSchema.optional(),
  result: WorkloadOptimizationResultSchema.optional(),
});
export type LeadCaptureRequest = z.infer<typeof LeadCaptureRequestSchema>;

export interface LeadRecord {
  readonly reportId: string | null;
  readonly email: string;
  readonly company: string | null;
  readonly role: string | null;
  readonly spendBand: SpendBand | null;
}
