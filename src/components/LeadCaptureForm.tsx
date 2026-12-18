"use client";

import { useState, type FormEvent } from "react";
import type { WorkloadInput, WorkloadOptimizationResult } from "@/lib/engine";
import { SpendBandSchema, type SpendBand } from "@/lib/reports/schemas";

interface LeadCaptureFormProps {
  workload: WorkloadInput;
  result: WorkloadOptimizationResult;
  existingReportId: string | null;
  onReportCreated: (reportId: string, reportUrl: string) => void;
}

export function LeadCaptureForm({
  workload,
  result,
  existingReportId,
  onReportCreated,
}: LeadCaptureFormProps) {
  const isPriceDropMode = result.recommendationTier === "already_efficient";
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [role, setRole] = useState("");
  const [spendBand, setSpendBand] = useState<SpendBand | "">("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    reportUrl: string | null;
    emailSent: boolean;
    emailNotice?: string;
  } | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportId: existingReportId ?? undefined,
          email,
          company: company.trim() || undefined,
          role: role.trim() || undefined,
          spendBand: spendBand || undefined,
          signupType: isPriceDropMode ? "price_drop_alert" : "report",
          workload,
          result,
        }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        error?: string;
        reportId?: string | null;
        reportUrl?: string | null;
        emailSent?: boolean;
        emailNotice?: string;
      };

      if (!response.ok || !json.ok) {
        setErrorMessage(
          json.error ?? "Unable to save your request right now. Please retry.",
        );
        return;
      }

      if (json.reportId && json.reportUrl) {
        onReportCreated(json.reportId, json.reportUrl);
      }

      setSuccessInfo({
        reportUrl: json.reportUrl ?? null,
        emailSent: Boolean(json.emailSent),
        emailNotice: json.emailNotice,
      });
    } catch {
      setErrorMessage("Network error submitting form. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      aria-labelledby="lead-capture-heading"
      className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
    >
      <h3
        id="lead-capture-heading"
        className="text-lg font-semibold text-zinc-900"
      >
        {isPriceDropMode
          ? "Tell me when model prices drop"
          : "Email me this optimization report"}
      </h3>
      <p className="mt-1 text-sm text-zinc-700">
        {isPriceDropMode
          ? "Your workload is already efficient (under $50/mo savings). Leave your email to get notified when provider prices drop, plus a public link to this snapshot."
          : "Receive a shareable report link by email. Your email and company details are stored separately and never shown on the public /r/[id] URL."}
      </p>

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="lead-email"
              className="block text-xs font-semibold text-zinc-800"
            >
              Email address (required)
            </label>
            <input
              id="lead-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
            />
          </div>

          <div>
            <label
              htmlFor="lead-company"
              className="block text-xs font-semibold text-zinc-800"
            >
              Company (optional)
            </label>
            <input
              id="lead-company"
              type="text"
              autoComplete="organization"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Acme AI"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
            />
          </div>

          <div>
            <label
              htmlFor="lead-role"
              className="block text-xs font-semibold text-zinc-800"
            >
              Role (optional)
            </label>
            <input
              id="lead-role"
              type="text"
              autoComplete="organization-title"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="VP Engineering / ML Lead"
              className="mt-1 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
            />
          </div>

          <div>
            <label
              htmlFor="lead-spend-band"
              className="block text-xs font-semibold text-zinc-800"
            >
              Monthly AI spend band (optional)
            </label>
            <select
              id="lead-spend-band"
              value={spendBand}
              onChange={(e) => setSpendBand(e.target.value as SpendBand | "")}
              className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
            >
              <option value="">Prefer not to say</option>
              {SpendBandSchema.options.map((band) => (
                <option key={band} value={band}>
                  {band}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-zinc-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
        >
          {submitting
            ? "Saving..."
            : isPriceDropMode
              ? "Notify me on price drops"
              : "Send me the report link"}
        </button>

        {errorMessage ? (
          <p
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900"
          >
            {errorMessage}
          </p>
        ) : null}

        {successInfo ? (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950"
          >
            <p className="font-semibold">Saved.</p>
            {successInfo.reportUrl ? (
              <p className="mt-1">
                Public share link (no email/company included):{" "}
                <a
                  href={successInfo.reportUrl}
                  className="font-mono underline hover:text-emerald-800"
                >
                  {successInfo.reportUrl}
                </a>
              </p>
            ) : null}
            <p className="mt-1 text-xs text-emerald-900">
              {successInfo.emailSent
                ? "Report email sent via Resend."
                : (successInfo.emailNotice ??
                  "Saved to database; email delivery is disabled in local mode.")}
            </p>
          </div>
        ) : null}
      </form>
    </section>
  );
}
