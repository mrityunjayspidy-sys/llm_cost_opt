import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  PublicReportSchema,
  type LeadRecord,
  type PublicReport,
} from "./schemas";
import type { WorkloadInput, WorkloadOptimizationResult } from "@/lib/engine";

// STUB: Process-local store used ONLY when SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
// are unset in local dev or tests.
const localReports = new Map<string, PublicReport>();
const localLeads: LeadRecord[] = [];

export function resetLocalReportsStoreForTests(): void {
  localReports.clear();
  localLeads.length = 0;
}

export function getLocalLeadsForTests(): readonly LeadRecord[] {
  return localLeads;
}

function createSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    return null;
  }
  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export interface ReportsRepository {
  savePublicReport(
    workload: WorkloadInput,
    result: WorkloadOptimizationResult,
  ): Promise<PublicReport>;
  getPublicReport(id: string): Promise<PublicReport | null>;
  saveLead(lead: LeadRecord): Promise<void>;
}

export function createReportsRepository(
  supabaseOverride?: SupabaseClient | null,
): ReportsRepository {
  const supabase =
    supabaseOverride === undefined ? createSupabaseAdmin() : supabaseOverride;

  return {
    async savePublicReport(workload, result): Promise<PublicReport> {
      const report: PublicReport = PublicReportSchema.parse({
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        workload,
        result,
      });

      if (!supabase) {
        localReports.set(report.id, report);
        return report;
      }

      const { error } = await supabase.from("reports").insert({
        id: report.id,
        public_json: report,
      });
      if (error) {
        throw new Error(`Failed to store public report: ${error.message}`);
      }
      return report;
    },

    async getPublicReport(id: string): Promise<PublicReport | null> {
      const uuidCheck = PublicReportSchema.shape.id.safeParse(id);
      if (!uuidCheck.success) {
        return null;
      }

      if (!supabase) {
        return localReports.get(id) ?? null;
      }

      const { data, error } = await supabase
        .from("reports")
        .select("public_json")
        .eq("id", id)
        .maybeSingle<{ public_json: unknown }>();

      if (error || !data) {
        return null;
      }

      const parsed = PublicReportSchema.safeParse(data.public_json);
      return parsed.success ? parsed.data : null;
    },

    async saveLead(lead: LeadRecord): Promise<void> {
      if (!supabase) {
        localLeads.push(lead);
        return;
      }

      const { error } = await supabase.from("leads").insert({
        report_id: lead.reportId,
        email: lead.email,
        company: lead.company,
        role: lead.role,
        spend_band: lead.spendBand,
      });
      if (error) {
        throw new Error(`Failed to save lead: ${error.message}`);
      }
    },
  };
}
