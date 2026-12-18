import { ImageResponse } from "next/og";
import { createReportsRepository } from "@/lib/reports";

export const alt = "LLM Cost Optimizer Savings Summary";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

function formatUsd(amount: number): string {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })}`;
}

export default async function Image({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const report = await createReportsRepository().getPublicReport(id);

  const headline = report
    ? report.result.recommendationTier === "already_efficient"
      ? "Already Efficient (<$50/mo)"
      : `Save ${formatUsd(report.result.totalMonthlySavingsUsd)}/mo`
    : "LLM Cost Optimizer";

  const subline = report
    ? `${formatUsd(report.result.totalAnnualSavingsUsd)}/yr estimated savings · ${formatUsd(report.result.totalCurrentMonthlyUsd)}/mo → ${formatUsd(report.result.totalOptimizedMonthlyUsd)}/mo`
    : "Deterministic 5-lever LLM spend analysis";

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#09090b",
          color: "#fafafa",
          padding: "64px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 28,
            color: "#34d399",
            fontWeight: 700,
            letterSpacing: "0.04em",
          }}
        >
          LLM COST OPTIMIZER
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          <div style={{ display: "flex", fontSize: 78, fontWeight: 800 }}>
            {headline}
          </div>
          <div style={{ display: "flex", fontSize: 32, color: "#d4d4d8" }}>
            {subline}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 22,
            color: "#a1a1aa",
          }}
        >
          <span>Model Switch · Routing · Caching · Batch · Capacity</span>
          <span>Public Report</span>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
