"use client";

import { useState, useSyncExternalStore } from "react";
import {
  MODEL_CATALOG,
  UNVERIFIED_MODELS,
  type ExcludedCatalogModel,
} from "@/data/models";
import {
  optimizeWorkload,
  ProviderSchema,
  QualityRequirementSchema,
  TaskTypeSchema,
  WorkloadInputSchema,
  type ModelPricing,
  type Provider,
  type QualityRequirement,
  type TaskType,
  type WorkloadInput,
  type WorkloadOptimizationResult,
} from "@/lib/engine";
import {
  IntakeApiResponseSchema,
  MAX_INTAKE_CHARS,
  type FieldSource,
  type IntakeFieldSources,
  type ModelStatus,
} from "@/lib/intake/schemas";
import { ResultsView } from "./ResultsView";

const STORAGE_KEY = "llm-cost-opt:workload-draft:v1";

interface EditableWorkloadLine {
  id: string;
  label: string;
  provider: Provider;
  modelId: string;
  requestsPerMonth: number;
  avgInputTokens: number;
  avgOutputTokens: number;
  taskType: TaskType;
  qualityRequirement: QualityRequirement;
  repeatedPrefixPct: number;
  waitTolerant24hPct: number;
  modelStatus: ModelStatus;
  modelWarning?: string;
  fieldSources?: IntakeFieldSources;
}

interface WorkloadDraft {
  plainText: string;
  applyCommittedCapacity: boolean;
  lines: EditableWorkloadLine[];
}

const DEFAULT_LINE: EditableWorkloadLine = {
  id: "line-1",
  label: "Primary workload",
  provider: "openai",
  modelId: "",
  requestsPerMonth: 10_000,
  avgInputTokens: 1_500,
  avgOutputTokens: 400,
  taskType: "chat",
  qualityRequirement: "good enough is fine",
  repeatedPrefixPct: 0,
  waitTolerant24hPct: 0,
  modelStatus: "unknown",
};

const DEFAULT_DRAFT: WorkloadDraft = {
  plainText: "",
  applyCommittedCapacity: true,
  lines: [DEFAULT_LINE],
};

let cachedRaw: string | null | undefined;
let cachedDraft: WorkloadDraft = DEFAULT_DRAFT;
const listeners = new Set<() => void>();

function readClientDraft(): WorkloadDraft {
  if (typeof window === "undefined") {
    return DEFAULT_DRAFT;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) {
      return cachedDraft;
    }
    cachedRaw = raw;
    if (!raw) {
      cachedDraft = DEFAULT_DRAFT;
      return cachedDraft;
    }
    const parsed = JSON.parse(raw) as Partial<WorkloadDraft>;
    cachedDraft = {
      plainText: typeof parsed.plainText === "string" ? parsed.plainText : "",
      applyCommittedCapacity:
        typeof parsed.applyCommittedCapacity === "boolean"
          ? parsed.applyCommittedCapacity
          : true,
      lines:
        Array.isArray(parsed.lines) && parsed.lines.length > 0
          ? parsed.lines
          : [DEFAULT_LINE],
    };
    return cachedDraft;
  } catch {
    return DEFAULT_DRAFT;
  }
}

function writeClientDraft(next: WorkloadDraft): void {
  try {
    const raw = JSON.stringify(next);
    cachedRaw = raw;
    cachedDraft = next;
    if (typeof window !== "undefined") {
      window.localStorage.setItem(STORAGE_KEY, raw);
    }
  } catch {
    cachedDraft = next;
  }
  listeners.forEach((listener) => listener());
}

function subscribeDraft(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      cachedRaw = undefined;
      listener();
    }
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function FieldBadge({ source }: { source?: FieldSource }) {
  if (!source) {
    return null;
  }
  const styles =
    source === "inferred"
      ? "bg-amber-100 text-amber-950 border-amber-400"
      : "bg-emerald-100 text-emerald-950 border-emerald-400";
  return (
    <span
      className={`ml-1.5 inline-block rounded border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${styles}`}
    >
      {source}
    </span>
  );
}

interface WorkloadIntakeClientProps {
  catalog?: readonly ModelPricing[];
  excludedModels?: readonly ExcludedCatalogModel[];
}

export function WorkloadIntakeClient({
  catalog = MODEL_CATALOG,
  excludedModels = catalog === MODEL_CATALOG ? UNVERIFIED_MODELS : [],
}: WorkloadIntakeClientProps) {
  const draft = useSyncExternalStore(
    subscribeDraft,
    readClientDraft,
    () => DEFAULT_DRAFT,
  );
  const { plainText, applyCommittedCapacity, lines } = draft;
  const [isParsing, setIsParsing] = useState(false);
  const [fallbackMessage, setFallbackMessage] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [computed, setComputed] = useState<{
    workload: WorkloadInput;
    result: WorkloadOptimizationResult;
  } | null>(null);

  function setPlainText(nextPlainText: string): void {
    writeClientDraft({ ...draft, plainText: nextPlainText });
  }

  function setLines(
    updater: (prev: EditableWorkloadLine[]) => EditableWorkloadLine[],
  ): void {
    writeClientDraft({ ...draft, lines: updater(draft.lines) });
  }

  async function handleIntakeParse() {
    if (!plainText.trim()) {
      setFallbackMessage(
        "Enter a workload description first, or fill in the manual form below.",
      );
      return;
    }

    setIsParsing(true);
    setFallbackMessage(null);
    setParseNotice(null);
    setComputed(null);

    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: plainText }),
      });
      const json: unknown = await response.json();
      const parsed = IntakeApiResponseSchema.safeParse(json);

      if (!parsed.success) {
        setFallbackMessage(
          "Received an unexpected response from AI intake. Please fill in the manual form below.",
        );
        return;
      }

      if (parsed.data.fallback) {
        setFallbackMessage(parsed.data.reason);
        return;
      }

      const mapped: EditableWorkloadLine[] = parsed.data.lines.map((line) => ({
        id: line.id,
        label: line.label,
        provider: line.provider,
        modelId: line.modelId,
        requestsPerMonth: line.requestsPerMonth,
        avgInputTokens: line.avgInputTokens,
        avgOutputTokens: line.avgOutputTokens,
        taskType: line.taskType,
        qualityRequirement: line.qualityRequirement,
        repeatedPrefixPct: Math.round(line.repeatedPrefixShare * 100),
        waitTolerant24hPct: Math.round(line.waitTolerant24hShare * 100),
        modelStatus: line.modelStatus,
        modelWarning: line.modelWarning,
        fieldSources: line.fieldSources,
      }));

      setLines(() => mapped);
      setParseNotice(
        "Review and edit extracted fields below before calculating cost. Values marked INFERRED were estimated by AI.",
      );
    } catch {
      setFallbackMessage(
        "Network error reaching AI intake. Please fill in the manual form below.",
      );
    } finally {
      setIsParsing(false);
    }
  }

  function updateLine(id: string, patch: Partial<EditableWorkloadLine>): void {
    setLines((prev) =>
      prev.map((line) => (line.id === id ? { ...line, ...patch } : line)),
    );
  }

  function addLine(): void {
    const firstModel = catalog[0];
    setLines((prev) => [
      ...prev,
      {
        ...DEFAULT_LINE,
        id: `line-${prev.length + 1}-${Date.now()}`,
        label: `Workload ${prev.length + 1}`,
        provider: firstModel?.provider ?? "openai",
        modelId: firstModel?.modelId ?? "",
        modelStatus: firstModel ? "known" : "unknown",
      },
    ]);
  }

  function removeLine(id: string): void {
    setLines((prev) =>
      prev.length > 1 ? prev.filter((line) => line.id !== id) : prev,
    );
  }

  function handleCalculate(nextCommitted?: boolean) {
    const committedFlag = nextCommitted ?? applyCommittedCapacity;
    setCalcError(null);

    if (catalog.length === 0) {
      setCalcError(
        "Verified model pricing catalog (src/data/models.ts) is currently empty. Add verified official model pricing before running calculations.",
      );
      setComputed(null);
      return;
    }

    const parsedWorkload = WorkloadInputSchema.safeParse({
      lines: lines.map((line) => ({
        id: line.id,
        label: line.label.trim() || undefined,
        provider: line.provider,
        modelId: line.modelId.trim(),
        requestsPerMonth: line.requestsPerMonth,
        avgInputTokens: line.avgInputTokens,
        avgOutputTokens: line.avgOutputTokens,
        taskType: line.taskType,
        qualityRequirement: line.qualityRequirement,
        repeatedPrefixPct: line.repeatedPrefixPct,
        waitTolerant24hPct: line.waitTolerant24hPct,
      })),
    });

    if (!parsedWorkload.success) {
      setCalcError(
        parsedWorkload.error.issues[0]?.message ??
          "Please fix invalid workload fields before calculating.",
      );
      setComputed(null);
      return;
    }

    try {
      const result = optimizeWorkload(parsedWorkload.data, catalog, {
        applyCommittedCapacity: committedFlag,
      });
      setComputed({ workload: parsedWorkload.data, result });
    } catch (error) {
      setCalcError(
        error instanceof Error
          ? error.message
          : "Unable to calculate optimization for the selected models.",
      );
      setComputed(null);
    }
  }

  return (
    <div className="space-y-8">
      <section
        aria-labelledby="intake-heading"
        className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
      >
        <h2 id="intake-heading" className="text-lg font-semibold text-zinc-950">
          1. Optional Plain-English Intake
        </h2>
        <p className="mt-1 text-sm text-zinc-700">
          Describe your LLM workloads in plain English (max {MAX_INTAKE_CHARS}{" "}
          characters). Review and edit inferred values before any cost is
          calculated.
        </p>

        <div className="mt-4">
          <label
            htmlFor="plain-english-intake"
            className="block text-sm font-medium text-zinc-900"
          >
            Workload description
          </label>
          <textarea
            id="plain-english-intake"
            rows={4}
            maxLength={MAX_INTAKE_CHARS}
            value={plainText}
            onChange={(e) => setPlainText(e.target.value)}
            placeholder="Example: We run a support bot on GPT-4-class models, about 40k chats a month, long system prompt, and a nightly job that tags 200k tickets."
            className="mt-1.5 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
            <span>
              {plainText.length} / {MAX_INTAKE_CHARS} characters
            </span>
            <button
              type="button"
              onClick={handleIntakeParse}
              disabled={isParsing}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 disabled:opacity-50"
            >
              {isParsing ? "Parsing..." : "Parse into workload form"}
            </button>
          </div>
        </div>

        {fallbackMessage ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950"
          >
            <strong className="font-semibold">Manual fallback active:</strong>{" "}
            {fallbackMessage}
          </div>
        ) : null}

        {parseNotice ? (
          <div
            role="status"
            className="mt-4 rounded-lg border border-emerald-400 bg-emerald-50 p-3 text-sm text-emerald-950"
          >
            {parseNotice}
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="manual-form-heading"
        className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="manual-form-heading"
              className="text-lg font-semibold text-zinc-950"
            >
              2. Workload Lines (Review &amp; Edit)
            </h2>
            <p className="mt-1 text-sm text-zinc-700">
              All edits persist automatically across reloads in local storage.
            </p>
          </div>
          <button
            type="button"
            onClick={addLine}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-900 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900"
          >
            + Add workload line
          </button>
        </div>

        {catalog.length === 0 || excludedModels.length > 0 ? (
          <div
            role="note"
            className="mt-4 rounded-lg border border-zinc-300 bg-zinc-100 p-3 text-xs text-zinc-800"
          >
            <p className="font-semibold">
              {catalog.length === 0
                ? "Verified pricing catalog (src/data/models.ts) currently has 0 verified models."
                : `${excludedModels.length} model(s) marked UNVERIFIED are excluded from recommendations:`}
            </p>
            {excludedModels.length > 0 ? (
              <p className="mt-1 text-zinc-700">
                Excluded UNVERIFIED slots ({excludedModels.length}):{" "}
                {excludedModels
                  .slice(0, 6)
                  .map((item) => item.raw.modelId)
                  .join(", ")}
                {excludedModels.length > 6
                  ? `, and ${excludedModels.length - 6} more`
                  : ""}
                . See <code>TODO_VERIFY.md</code> and{" "}
                <code>PRICING_SOURCES.md</code>.
              </p>
            ) : null}
          </div>
        ) : null}

        <div className="mt-6 space-y-6">
          {lines.map((line, index) => {
            const providerModels = catalog.filter(
              (m) => m.provider === line.provider,
            );
            const prefix = `line-${line.id}`;

            return (
              <fieldset
                key={line.id}
                className="rounded-lg border border-zinc-200 p-4"
              >
                <legend className="px-2 text-sm font-semibold text-zinc-950">
                  Line {index + 1}: {line.label || "Untitled"}
                </legend>

                {line.modelStatus === "unknown" && line.modelWarning ? (
                  <p className="mb-3 rounded border border-amber-400 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    {line.modelWarning}
                  </p>
                ) : null}

                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label
                      htmlFor={`${prefix}-label`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Workload label
                    </label>
                    <input
                      id={`${prefix}-label`}
                      type="text"
                      value={line.label}
                      onChange={(e) =>
                        updateLine(line.id, { label: e.target.value })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-provider`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Provider
                      <FieldBadge source={line.fieldSources?.provider} />
                    </label>
                    <select
                      id={`${prefix}-provider`}
                      value={line.provider}
                      onChange={(e) => {
                        const nextProvider = e.target.value as Provider;
                        const firstForProvider = catalog.find(
                          (m) => m.provider === nextProvider,
                        );
                        updateLine(line.id, {
                          provider: nextProvider,
                          modelId: firstForProvider?.modelId ?? line.modelId,
                          modelStatus: firstForProvider ? "known" : "unknown",
                        });
                      }}
                      className="mt-1 w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    >
                      {ProviderSchema.options.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-model`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Model ID
                      <FieldBadge source={line.fieldSources?.modelId} />
                    </label>
                    {providerModels.length > 0 ? (
                      <select
                        id={`${prefix}-model`}
                        value={line.modelId}
                        onChange={(e) =>
                          updateLine(line.id, {
                            modelId: e.target.value,
                            modelStatus: "known",
                            modelWarning: undefined,
                          })
                        }
                        className="mt-1 w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                      >
                        <option value="">Select verified model</option>
                        {providerModels.map((m) => (
                          <option key={m.modelId} value={m.modelId}>
                            {m.displayName} ({m.tier})
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        id={`${prefix}-model`}
                        type="text"
                        value={line.modelId}
                        placeholder="e.g. model ID from models.ts"
                        onChange={(e) =>
                          updateLine(line.id, { modelId: e.target.value })
                        }
                        className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                      />
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-requests`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Requests / month
                      <FieldBadge
                        source={line.fieldSources?.requestsPerMonth}
                      />
                    </label>
                    <input
                      id={`${prefix}-requests`}
                      type="number"
                      min={1}
                      value={line.requestsPerMonth}
                      onChange={(e) =>
                        updateLine(line.id, {
                          requestsPerMonth: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-input-tokens`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Avg input tokens
                      <FieldBadge source={line.fieldSources?.avgInputTokens} />
                    </label>
                    <input
                      id={`${prefix}-input-tokens`}
                      type="number"
                      min={1}
                      value={line.avgInputTokens}
                      onChange={(e) =>
                        updateLine(line.id, {
                          avgInputTokens: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-output-tokens`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Avg output tokens
                      <FieldBadge source={line.fieldSources?.avgOutputTokens} />
                    </label>
                    <input
                      id={`${prefix}-output-tokens`}
                      type="number"
                      min={1}
                      value={line.avgOutputTokens}
                      onChange={(e) =>
                        updateLine(line.id, {
                          avgOutputTokens: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-task-type`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Task type
                      <FieldBadge source={line.fieldSources?.taskType} />
                    </label>
                    <select
                      id={`${prefix}-task-type`}
                      value={line.taskType}
                      onChange={(e) =>
                        updateLine(line.id, {
                          taskType: e.target.value as TaskType,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    >
                      {TaskTypeSchema.options.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-quality`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Quality requirement
                      <FieldBadge
                        source={line.fieldSources?.qualityRequirement}
                      />
                    </label>
                    <select
                      id={`${prefix}-quality`}
                      value={line.qualityRequirement}
                      onChange={(e) =>
                        updateLine(line.id, {
                          qualityRequirement: e.target
                            .value as QualityRequirement,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 bg-white px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    >
                      {QualityRequirementSchema.options.map((q) => (
                        <option key={q} value={q}>
                          {q}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-prefix-pct`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Repeated prefix (%)
                      <FieldBadge
                        source={line.fieldSources?.repeatedPrefixShare}
                      />
                    </label>
                    <input
                      id={`${prefix}-prefix-pct`}
                      type="number"
                      min={0}
                      max={100}
                      value={line.repeatedPrefixPct}
                      onChange={(e) =>
                        updateLine(line.id, {
                          repeatedPrefixPct: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={`${prefix}-batch-pct`}
                      className="block text-xs font-semibold text-zinc-800"
                    >
                      Can wait 24h (%)
                      <FieldBadge
                        source={line.fieldSources?.waitTolerant24hShare}
                      />
                    </label>
                    <input
                      id={`${prefix}-batch-pct`}
                      type="number"
                      min={0}
                      max={100}
                      value={line.waitTolerant24hPct}
                      onChange={(e) =>
                        updateLine(line.id, {
                          waitTolerant24hPct: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-950 focus:border-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900/20"
                    />
                  </div>
                </div>

                {lines.length > 1 ? (
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeLine(line.id)}
                      className="text-xs font-semibold text-red-700 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
                    >
                      Remove line {index + 1}
                    </button>
                  </div>
                ) : null}
              </fieldset>
            );
          })}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-zinc-200 pt-5">
          <label
            htmlFor="committed-capacity-toggle"
            className="flex items-center gap-2 text-sm text-zinc-800"
          >
            <input
              id="committed-capacity-toggle"
              type="checkbox"
              checked={applyCommittedCapacity}
              onChange={(e) => {
                const next = e.target.checked;
                writeClientDraft({ ...draft, applyCommittedCapacity: next });
                if (computed) {
                  handleCalculate(next);
                }
              }}
              className="h-4 w-4 rounded border-zinc-400 text-zinc-900 focus:ring-zinc-900"
            />
            Assume flat 20% committed-capacity discount (Lever 5)
          </label>

          <button
            type="button"
            onClick={() => handleCalculate()}
            className="rounded-lg bg-emerald-800 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-800"
          >
            Calculate optimization
          </button>
        </div>

        {calcError ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900"
          >
            {calcError}
          </div>
        ) : null}
      </section>

      {computed ? (
        <ResultsView
          workload={computed.workload}
          result={computed.result}
        />
      ) : null}
    </div>
  );
}
