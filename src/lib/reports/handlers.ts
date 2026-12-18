import { extractClientIp } from "@/lib/intake";
import { sendReportEmail, type SendEmailOutcome } from "./email";
import { checkLeadRateLimit } from "./rate-limit";
import {
  CreateReportRequestSchema,
  LeadCaptureRequestSchema,
  type PublicReport,
} from "./schemas";
import {
  createReportsRepository,
  type ReportsRepository,
} from "./store";

export interface ReportHandlerDeps {
  repository?: ReportsRepository;
  limitIp?: (ip: string) => Promise<{ success: boolean }>;
  sendEmail?: (params: {
    toEmail: string;
    reportUrl: string;
    monthlySavingsUsd: number;
    annualSavingsUsd: number;
    signupType: "report" | "price_drop_alert";
  }) => Promise<SendEmailOutcome>;
  baseUrl?: string;
}

function resolveBaseUrl(request: Request, override?: string): string {
  if (override) {
    return override.replace(/\/$/, "");
  }
  const envUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (envUrl) {
    return envUrl.replace(/\/$/, "");
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export async function handleCreateReportPost(
  request: Request,
  deps: ReportHandlerDeps = {},
): Promise<{
  status: number;
  body:
    | { ok: true; id: string; url: string; report: PublicReport }
    | { ok: false; error: string };
}> {
  const ip = extractClientIp(request.headers);
  const rate = await checkLeadRateLimit(ip, deps.limitIp);
  if (!rate.success) {
    return {
      status: 429,
      body: { ok: false, error: "Too many report requests. Try again shortly." },
    };
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return { status: 400, body: { ok: false, error: "Invalid JSON body." } };
  }

  const parsed = CreateReportRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid report payload.",
      },
    };
  }

  const repo = deps.repository ?? createReportsRepository();
  const report = await repo.savePublicReport(
    parsed.data.workload,
    parsed.data.result,
  );
  const baseUrl = resolveBaseUrl(request, deps.baseUrl);
  return {
    status: 201,
    body: {
      ok: true,
      id: report.id,
      url: `${baseUrl}/r/${report.id}`,
      report,
    },
  };
}

export async function handleLeadCapturePost(
  request: Request,
  deps: ReportHandlerDeps = {},
): Promise<{
  status: number;
  body:
    | {
        ok: true;
        reportId: string | null;
        reportUrl: string | null;
        emailSent: boolean;
        emailNotice?: string;
      }
    | { ok: false; error: string };
}> {
  const ip = extractClientIp(request.headers);
  const rate = await checkLeadRateLimit(ip, deps.limitIp);
  if (!rate.success) {
    return {
      status: 429,
      body: {
        ok: false,
        error: "Too many submissions from your IP. Please wait a minute.",
      },
    };
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return { status: 400, body: { ok: false, error: "Invalid JSON body." } };
  }

  const parsed = LeadCaptureRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return {
      status: 400,
      body: {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid lead submission.",
      },
    };
  }

  const repo = deps.repository ?? createReportsRepository();
  let publicReport: PublicReport | null = null;

  if (parsed.data.reportId) {
    publicReport = await repo.getPublicReport(parsed.data.reportId);
  }
  if (!publicReport && parsed.data.workload && parsed.data.result) {
    publicReport = await repo.savePublicReport(
      parsed.data.workload,
      parsed.data.result,
    );
  }

  const reportId = publicReport?.id ?? parsed.data.reportId ?? null;
  await repo.saveLead({
    reportId,
    email: parsed.data.email,
    company: parsed.data.company || null,
    role: parsed.data.role || null,
    spendBand: parsed.data.spendBand ?? null,
  });

  const baseUrl = resolveBaseUrl(request, deps.baseUrl);
  const reportUrl = reportId ? `${baseUrl}/r/${reportId}` : null;

  let emailSent = false;
  let emailNotice: string | undefined;
  if (reportUrl) {
    const emailSender = deps.sendEmail ?? sendReportEmail;
    const emailOutcome = await emailSender({
      toEmail: parsed.data.email,
      reportUrl,
      monthlySavingsUsd: publicReport?.result.totalMonthlySavingsUsd ?? 0,
      annualSavingsUsd: publicReport?.result.totalAnnualSavingsUsd ?? 0,
      signupType: parsed.data.signupType,
    });
    emailSent = emailOutcome.sent;
    if (!emailOutcome.sent) {
      emailNotice = emailOutcome.reason;
    }
  }

  return {
    status: 201,
    body: {
      ok: true,
      reportId,
      reportUrl,
      emailSent,
      emailNotice,
    },
  };
}
