"use client";

import { useState } from "react";
import type { WorkloadInput, WorkloadOptimizationResult } from "@/lib/engine";
import { LeadCaptureForm } from "./LeadCaptureForm";
import { LeverContributionChart } from "./LeverContributionChart";

interface ResultsViewProps {
  workload: WorkloadInput;
  result: WorkloadOptimizationResult;
  isPublicShareView?: boolean;
  initialReportId?: string | null;
}

function formatUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function ResultsView({
  workload,
  result,
  isPublicShareView = false,
  initialReportId = null,
}: ResultsViewProps) {
  const [reportId, setReportId] = useState<string | null>(initialReportId);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);

  async function handleCreateShareLink() {
    setSharing(true);
    setShareError(null);
    try {
      const response = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workload, result }),
      });
      const json = (await response.json()) as {
        ok?: boolean;
        id?: string;
        url?: string;
        error?: string;
      };
      if (!response.ok || !json.ok || !json.id || !json.url) {
        setShareError(json.error ?? "Could not create shareable report link.");
        return;
      }
      setReportId(json.id);
      setShareUrl(json.url);
    } catch {
      setShareError("Network error while creating shareable report link.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <section aria-labelledby="results-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="results-heading" className="text-2xl font-bold text-zinc-950">
            Optimization Results
          </h2>
          <p className="mt-1 text-sm text-zinc-700">{result.honestAssessment}</p>
        </div>

        {!isPublicShareView ? (
          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={handleCreateShareLink}
              disabled={sharing}
              className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
            >
              {sharing ? "Generating link..." : "Create public share link"}
            </button>
            {shareUrl ? (
              <a
                href={shareUrl}
                className="text-xs font-mono text-emerald-800 underline"
              >
                {shareUrl}
              </a>
            ) : null}
            {shareError ? (
              <p role="alert" className="text-xs text-red-700">
                {shareError}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Headline savings KPI cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
            Current Monthly Spend
          </p>
          <p className="mt-2 text-3xl font-bold text-zinc-950">
            {formatUsd(result.totalCurrentMonthlyUsd)}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
            Optimised Monthly Spend
          </p>
          <p className="mt-2 text-3xl font-bold text-emerald-800">
            {formatUsd(result.totalOptimizedMonthlyUsd)}
          </p>
          <p className="mt-1 text-xs text-zinc-600">
            {result.savingsPct.toFixed(1)}% reduction ({formatUsd(result.totalMonthlySavingsUsd)}/mo saved)
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
            Estimated Annual Savings
          </p>
          <p className="mt-2 text-3xl font-bold text-zinc-950">
            {formatUsd(result.totalAnnualSavingsUsd)}
          </p>
        </div>
      </div>

      {/* Committed capacity assumption disclosure */}
      <div className="rounded-lg border border-zinc-200 bg-zinc-100 px-4 py-3 text-xs text-zinc-800">
        <strong>Lever 5 Assumption:</strong>{" "}
        {result.committedCapacityAssumed
          ? "Optimised spend includes an assumed flat 20% committed-capacity discount applied strictly after model switch, routing, caching, and 24h batch."
          : "Committed-capacity discount (flat 20%) is currently turned off."}
      </div>

      {/* Threshold-based CTA (> $1,000/mo Meterline CTA vs < $50/mo honest notice) */}
      {result.recommendationTier === "high_savings" ? (
        <aside
          aria-label="High savings Meterline recommendation"
          className="rounded-xl border border-emerald-700 bg-emerald-950 p-6 text-white shadow-sm"
        >
          <h3 className="text-lg font-bold">
            Save {formatUsd(result.totalMonthlySavingsUsd)}/mo (
            {formatUsd(result.totalAnnualSavingsUsd)}/yr) with Meterline
          </h3>
          <p className="mt-1 text-sm text-emerald-100">
            Your workloads cross $1,000/mo in actionable savings. Meterline can
            automate model routing, prompt cache tracking, and batch scheduling
            without manual rewrites.
          </p>
          <a
            href="#lead-capture-heading"
            className="mt-4 inline-block rounded-lg bg-white px-4 py-2 text-sm font-semibold text-emerald-950 hover:bg-emerald-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Get your Meterline savings plan
          </a>
        </aside>
      ) : null}

      {result.recommendationTier === "already_efficient" ? (
        <aside
          aria-label="Already efficient workload notice"
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950"
        >
          <h3 className="text-base font-semibold">
            Already Cost-Efficient (Savings Under $50/mo)
          </h3>
          <p className="mt-1 text-sm">
            We will not invent artificial savings. Sign up below to be notified
            if provider token prices drop for your models.
          </p>
        </aside>
      ) : null}

      <LeverContributionChart leverTotals={result.leverTotals} />

      {/* Per-line breakdown */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold text-zinc-900">
          Per-Line Breakdown &amp; Top-3 Model Options
        </h3>

        {result.lines.map((line, index) => (
          <article
            key={line.lineId}
            className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h4 className="text-base font-semibold text-zinc-950">
                Line {index + 1}: {line.label || line.lineId}
              </h4>
              <p className="text-sm font-medium text-zinc-800">
                {formatUsd(line.currentMonthlyUsd)}/mo →{" "}
                <span className="font-bold text-emerald-800">
                  {formatUsd(line.optimizedMonthlyUsd)}/mo
                </span>
              </p>
            </div>

            <p className="mt-2 text-sm text-zinc-700">{line.oneSentenceReason}</p>

            <div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-700">
              <span>
                Primary model: <strong>{line.originalModelId}</strong> →{" "}
                <strong>{line.resultingModelId}</strong>
              </span>
              {line.routedEasyModelId && line.routedEasySharePct > 0 ? (
                <span>
                  Easy-request split ({line.routedEasySharePct}%):{" "}
                  <strong>{line.routedEasyModelId}</strong>
                </span>
              ) : null}
            </div>

            {/* 5-lever sequential table */}
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-zinc-600">
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Lever
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Before
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      After
                    </th>
                    <th scope="col" className="py-2 pr-3 font-semibold">
                      Saved
                    </th>
                    <th scope="col" className="py-2 font-semibold">
                      Reason
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {line.levers.map((lever) => (
                    <tr
                      key={lever.lever}
                      className="border-b border-zinc-100 text-zinc-800"
                    >
                      <td className="py-2 pr-3 font-medium">{lever.label}</td>
                      <td className="py-2 pr-3">{formatUsd(lever.costBeforeUsd)}</td>
                      <td className="py-2 pr-3">{formatUsd(lever.costAfterUsd)}</td>
                      <td className="py-2 pr-3 font-semibold text-emerald-800">
                        {formatUsd(lever.savingsUsd)}
                      </td>
                      <td className="py-2 text-zinc-700">{lever.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Top-3 model options */}
            <div className="mt-5">
              <h5 className="text-xs font-semibold uppercase tracking-wide text-zinc-600">
                Top-3 Model Options (Baseline Token Spend)
              </h5>
              <div className="mt-2 grid gap-3 sm:grid-cols-3">
                {line.topModelOptions.map((opt) => (
                  <div
                    key={`${opt.provider}-${opt.modelId}`}
                    className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs"
                  >
                    <p className="font-semibold text-zinc-950">
                      {opt.displayName}
                    </p>
                    <p className="mt-0.5 text-zinc-600">
                      {opt.provider} · {opt.tier}
                    </p>
                    <p className="mt-1.5 text-sm font-bold text-zinc-900">
                      {formatUsd(opt.estimatedMonthlyCostUsd)}/mo
                    </p>
                    <p className="mt-1 text-zinc-700">{opt.tradeOff}</p>
                  </div>
                ))}
              </div>
            </div>
          </article>
        ))}
      </div>

      {!isPublicShareView ? (
        <LeadCaptureForm
          workload={workload}
          result={result}
          existingReportId={reportId}
          onReportCreated={(newId, newUrl) => {
            setReportId(newId);
            setShareUrl(newUrl);
          }}
        />
      ) : null}
    </section>
  );
}
