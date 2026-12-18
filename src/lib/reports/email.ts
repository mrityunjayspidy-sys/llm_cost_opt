import { Resend } from "resend";

export interface ReportEmailParams {
  toEmail: string;
  reportUrl: string;
  monthlySavingsUsd: number;
  annualSavingsUsd: number;
  signupType: "report" | "price_drop_alert";
}

export type SendEmailOutcome =
  | { sent: true; messageId: string }
  | { sent: false; reason: string };

export async function sendReportEmail(
  params: ReportEmailParams,
  resendClient?: Resend,
): Promise<SendEmailOutcome> {
  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL;

  if (!resendClient && (!apiKey || !fromEmail)) {
    return {
      sent: false,
      reason:
        "Email delivery skipped: RESEND_API_KEY or RESEND_FROM_EMAIL is not configured.",
    };
  }

  const client = resendClient ?? new Resend(apiKey);
  const from = fromEmail || "LLM Cost Optimizer <noreply@example.com>";
  const isAlert = params.signupType === "price_drop_alert";

  const subject = isAlert
    ? "Price-drop alerts enabled — your LLM Cost Optimizer report"
    : `Your LLM Cost Optimization Report ($${params.monthlySavingsUsd.toFixed(0)}/mo potential savings)`;

  const text = isAlert
    ? `You are subscribed to price-drop notifications.\n\nView your saved report: ${params.reportUrl}\n`
    : `Estimated monthly savings: $${params.monthlySavingsUsd.toFixed(2)}/mo ($${params.annualSavingsUsd.toFixed(2)}/yr).\n\nView your shareable report: ${params.reportUrl}\n`;

  const html = isAlert
    ? `<p>You are subscribed to model price-drop alerts.</p><p><a href="${params.reportUrl}">View your saved report</a></p>`
    : `<p>Estimated monthly savings: <strong>$${params.monthlySavingsUsd.toFixed(2)}/mo</strong> ($${params.annualSavingsUsd.toFixed(2)}/yr).</p><p><a href="${params.reportUrl}">Open your shareable report</a></p>`;

  const { data, error } = await client.emails.send({
    from,
    to: [params.toEmail],
    subject,
    html,
    text,
  });

  if (error || !data?.id) {
    return {
      sent: false,
      reason: error?.message ?? "Failed to send email via Resend.",
    };
  }

  return { sent: true, messageId: data.id };
}
