import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import type { ModelPricing } from "@/lib/engine";
import { WorkloadIntakeClient } from "@/components/WorkloadIntakeClient";

class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver =
  ResizeObserverMock as unknown as typeof ResizeObserver;

const UI_CATALOG: readonly ModelPricing[] = [
  {
    provider: "openai",
    modelId: "test-gpt-flagship",
    displayName: "Test GPT Flagship",
    tier: "flagship",
    inputPer1M: 10,
    outputPer1M: 30,
    cacheReadPer1M: 2.5,
    batchDiscount: 0.5,
    sourceUrl: "https://example.test/openai",
    checkedOn: "2026-12-18",
  },
  {
    provider: "google",
    modelId: "test-gemini-mid",
    displayName: "Test Gemini Mid",
    tier: "mid-tier",
    inputPer1M: 0.5,
    outputPer1M: 1.5,
    sourceUrl: "https://example.test/google",
    checkedOn: "2026-12-18",
  },
  {
    provider: "groq",
    modelId: "test-groq-small",
    displayName: "Test Groq Small",
    tier: "smallest",
    inputPer1M: 0.05,
    outputPer1M: 0.1,
    sourceUrl: "https://example.test/groq",
    checkedOn: "2026-12-18",
  },
];

describe("WorkloadIntakeClient and ResultsView", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  test("persists workload edits in localStorage and renders results, Recharts chart, Meterline CTA, and lead form", () => {
    const { unmount } = render(<WorkloadIntakeClient catalog={UI_CATALOG} />);

    const modelSelect = screen.getByLabelText(/Model ID/i);
    fireEvent.change(modelSelect, { target: { value: "test-gpt-flagship" } });

    const reqInput = screen.getByLabelText(/Requests \/ month/i);
    fireEvent.change(reqInput, { target: { value: "200000" } });

    unmount();

    // Remount to confirm localStorage persistence survives reloads
    render(<WorkloadIntakeClient catalog={UI_CATALOG} />);
    expect(
      (screen.getByLabelText(/Requests \/ month/i) as HTMLInputElement).value,
    ).toBe("200000");

    fireEvent.click(
      screen.getByRole("button", { name: /Calculate optimization/i }),
    );

    expect(
      screen.getByRole("heading", { name: /Optimization Results/i }),
    ).toBeDefined();
    expect(
      screen.getByText(/Monthly Savings by Optimization Lever/i),
    ).toBeDefined();
    expect(
      screen.getByRole("link", { name: /Get your Meterline savings plan/i }),
    ).toBeDefined();
    expect(
      screen.getByLabelText(/Email address \(required\)/i),
    ).toBeDefined();
  });

  test("shows honest <$50/mo notice and price-drop signup when already efficient", () => {
    render(<WorkloadIntakeClient catalog={UI_CATALOG} />);

    fireEvent.change(screen.getByLabelText(/Provider/i), {
      target: { value: "groq" },
    });
    fireEvent.change(screen.getByLabelText(/Model ID/i), {
      target: { value: "test-groq-small" },
    });
    fireEvent.change(screen.getByLabelText(/Requests \/ month/i), {
      target: { value: "5000" },
    });
    fireEvent.change(screen.getByLabelText(/Quality requirement/i), {
      target: { value: "cheapest that works" },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Calculate optimization/i }),
    );

    expect(
      screen.getByText(/Already Cost-Efficient \(Savings Under \$50\/mo\)/i),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { name: /Tell me when model prices drop/i }),
    ).toBeDefined();
  });
});
