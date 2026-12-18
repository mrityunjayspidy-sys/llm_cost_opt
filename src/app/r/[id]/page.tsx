import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ResultsView } from "@/components/ResultsView";
import { createReportsRepository } from "@/lib/reports";

function formatUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const report = await createReportsRepository().getPublicReport(id);

  if (!report) {
    return {
      title: "Report Not Found | LLM Cost Optimizer",
      description: "This LLM cost optimization report could not be found.",
    };
  }

  const monthlySavings = formatUsd(report.result.totalMonthlySavingsUsd);
  const annualSavings = formatUsd(report.result.totalAnnualSavingsUsd);
  const title = `Save ${monthlySavings}/mo (${annualSavings}/yr) — LLM Cost Optimizer Report`;
  const description = `${report.result.savingsPct.toFixed(1)}% estimated LLM spend reduction across ${report.result.lines.length} workload line(s), computed deterministically.`;

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

async function PublicReportContent({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const report = await createReportsRepository().getPublicReport(id);

  if (!report) {
    notFound();
  }

  return (
    <>
      <div className="mb-6 rounded-lg border border-zinc-200 bg-white px-4 py-3 text-xs text-zinc-700">
        Public report ID: <code className="font-mono">{report.id}</code> ·
        Created{" "}
        <time dateTime={report.createdAt}>
          {new Date(report.createdAt).toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
          })}
        </time>{" "}
        · Personal contact fields are never stored in public report JSON.
      </div>
      <ResultsView
        workload={report.workload}
        result={report.result}
        isPublicShareView
        initialReportId={report.id}
      />
    </>
  );
}

export default function PublicReportPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900">
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-zinc-950">
              Shared LLM Cost Optimization Report
            </h1>
          </div>
          <Link
            href="/"
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
          >
            Run your own workload
          </Link>
        </header>

        <Suspense
          fallback={
            <p className="rounded-xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600">
              Loading optimization report...
            </p>
          }
        >
          <PublicReportContent params={params} />
        </Suspense>
      </main>
    </div>
  );
}
