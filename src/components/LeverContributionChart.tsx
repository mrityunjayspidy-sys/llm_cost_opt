"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { WorkloadOptimizationResult } from "@/lib/engine";

interface LeverContributionChartProps {
  leverTotals: WorkloadOptimizationResult["leverTotals"];
}

function formatUsd(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function LeverContributionChart({
  leverTotals,
}: LeverContributionChartProps) {
  const chartData = leverTotals.map((item) => ({
    name: item.label.replace(" (20%)", ""),
    savingsUsd: Math.round(item.savingsUsd * 100) / 100,
  }));

  return (
    <figure className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
      <figcaption className="text-base font-semibold text-zinc-900">
        Monthly Savings by Optimization Lever (Sequential, No Double-Counting)
      </figcaption>
      <p className="mt-1 text-xs text-zinc-600">
        Each bar shows the marginal monthly dollar reduction after prior levers
        have already reduced spend.
      </p>

      <div className="mt-4 h-72 w-full">
        <ResponsiveContainer
          width="100%"
          height={288}
          minWidth={280}
          initialDimension={{ width: 640, height: 288 }}
        >
          <BarChart
            data={chartData}
            margin={{ top: 12, right: 16, left: 8, bottom: 24 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
            <XAxis
              dataKey="name"
              tick={{ fill: "#18181b", fontSize: 12 }}
              interval={0}
              angle={-12}
              textAnchor="end"
              height={54}
            />
            <YAxis
              tick={{ fill: "#18181b", fontSize: 12 }}
              tickFormatter={(val: number) => `$${val}`}
            />
            <Tooltip
              formatter={(value) => {
                const numeric = typeof value === "number" ? value : Number(value);
                return [formatUsd(Number.isFinite(numeric) ? numeric : 0), "Monthly savings"];
              }}
            />
            <Bar
              dataKey="savingsUsd"
              name="Monthly Savings (USD)"
              fill="#0f172a"
              radius={[6, 6, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>

      {/* Screen-reader accessible summary of the chart data */}
      <table className="sr-only">
        <caption>Monthly savings contribution by optimization lever</caption>
        <thead>
          <tr>
            <th scope="col">Lever</th>
            <th scope="col">Monthly savings (USD)</th>
          </tr>
        </thead>
        <tbody>
          {chartData.map((row) => (
            <tr key={row.name}>
              <td>{row.name}</td>
              <td>{formatUsd(row.savingsUsd)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
