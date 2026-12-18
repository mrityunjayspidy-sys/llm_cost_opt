"use client";

import { useState, useSyncExternalStore } from "react";
import {
  ProviderSchema,
  QualityRequirementSchema,
  TaskTypeSchema,
  type Provider,
  type QualityRequirement,
  type TaskType,
} from "@/lib/engine";
import {
  IntakeApiResponseSchema,
  MAX_INTAKE_CHARS,
  type FieldSource,
  type IntakeFieldSources,
  type ModelStatus,
} from "@/lib/intake/schemas";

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
  const raw = JSON.stringify(next);
  cachedRaw = raw;
  cachedDraft = next;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, raw);
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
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
      ? "bg-amber-100 text-amber-900 border-amber-300"
      : "bg-emerald-100 text-emerald-900 border-emerald-300";
  return (
    <span
      className={`ml-1.5 inline-block rounded border px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide ${styles}`}
    >
      {source}
    </span>
  );
}

export function WorkloadIntakeClient() {
  const draft = useSyncExternalStore(
    subscribeDraft,
    readClientDraft,
    () => DEFAULT_DRAFT,
  );
  const { plainText, lines } = draft;
  const [isParsing, setIsParsing] = useState(false);
  const [fallbackMessage, setFallbackMessage] = useState<string | null>(null);
  const [parseNotice, setParseNotice] = useState<string | null>(null);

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

  function updateLine(
    id: string,
    patch: Partial<EditableWorkloadLine>,
  ): void {
    setLines((prev) =>
      prev.map((line) => (line.id === id ? { ...line, ...patch } : line)),
    );
  }

  function addLine(): void {
    setLines((prev) => [
      ...prev,
      {
        ...DEFAULT_LINE,
        id: `line-${prev.length + 1}-${Date.now()}`,
        label: `Workload ${prev.length + 1}`,
      },
    ]);
  }

  function removeLine(id: string): void {
    setLines((prev) =>
      prev.length > 1 ? prev.filter((line) => line.id !== id) : prev,
    );
  }

  return (
    <div className="space-y-8">
      <section
        aria-labelledby="intake-heading"
        className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
      >
        <h2
          id="intake-heading"
          className="text-lg font-semibold text-zinc-900"
        >
          1. Optional Plain-English Intake
        </h2>
        <p className="mt-1 text-sm text-zinc-600">
          Describe your LLM workloads in plain English (max {MAX_INTAKE_CHARS}{" "}
          characters). You will review and edit every inferred field before any
          cost is calculated.
        </p>

        <div className="mt-4">
          <label
            htmlFor="plain-english-intake"
            className="block text-sm font-medium text-zinc-800"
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
            className="mt-1.5 w-full rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:outline-none"
          />
          <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
            <span>
              {plainText.length} / {MAX_INTAKE_CHARS} characters
            </span>
            <button
              type="button"
              onClick={handleIntakeParse}
              disabled={isParsing}
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-50"
            >
              {isParsing ? "Parsing..." : "Parse into workload form"}
            </button>
          </div>
        </div>

        {fallbackMessage ? (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"
          >
            <strong className="font-semibold">Manual fallback active:</strong>{" "}
            {fallbackMessage}
          </div>
        ) : null}

        {parseNotice ? (
          <div
            role="status"
            className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-950"
          >
            {parseNotice}
          </div>
        ) : null}
      </section>

      <section
        aria-labelledby="manual-form-heading"
        className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center justify-between">
          <div>
            <h2
              id="manual-form-heading"
              className="text-lg font-semibold text-zinc-900"
            >
              2. Workload Lines (Review &amp; Edit)
            </h2>
            <p className="mt-1 text-sm text-zinc-600">
              All edits persist automatically across page reloads.
            </p>
          </div>
          <button
            type="button"
            onClick={addLine}
            className="rounded-lg border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
          >
            + Add workload line
          </button>
        </div>

        <div className="mt-6 space-y-6">
          {lines.map((line, index) => (
            <fieldset
              key={line.id}
              className="rounded-lg border border-zinc-200 p-4"
            >
              <legend className="px-2 text-sm font-semibold text-zinc-900">
                Line {index + 1}: {line.label || "Untitled"}
              </legend>

              {line.modelStatus === "unknown" && line.modelWarning ? (
                <p className="mb-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  {line.modelWarning}
                </p>
              ) : null}

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <label className="block text-xs font-medium text-zinc-700">
                  Label
                  <input
                    type="text"
                    value={line.label}
                    onChange={(e) =>
                      updateLine(line.id, { label: e.target.value })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Provider
                  <FieldBadge source={line.fieldSources?.provider} />
                  <select
                    value={line.provider}
                    onChange={(e) =>
                      updateLine(line.id, {
                        provider: e.target.value as Provider,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  >
                    {ProviderSchema.options.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Model ID
                  <FieldBadge source={line.fieldSources?.modelId} />
                  <input
                    type="text"
                    value={line.modelId}
                    placeholder="Select after catalog verification"
                    onChange={(e) =>
                      updateLine(line.id, { modelId: e.target.value })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Requests / month
                  <FieldBadge source={line.fieldSources?.requestsPerMonth} />
                  <input
                    type="number"
                    min={1}
                    value={line.requestsPerMonth}
                    onChange={(e) =>
                      updateLine(line.id, {
                        requestsPerMonth: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Avg input tokens
                  <FieldBadge source={line.fieldSources?.avgInputTokens} />
                  <input
                    type="number"
                    min={1}
                    value={line.avgInputTokens}
                    onChange={(e) =>
                      updateLine(line.id, {
                        avgInputTokens: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Avg output tokens
                  <FieldBadge source={line.fieldSources?.avgOutputTokens} />
                  <input
                    type="number"
                    min={1}
                    value={line.avgOutputTokens}
                    onChange={(e) =>
                      updateLine(line.id, {
                        avgOutputTokens: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Task type
                  <FieldBadge source={line.fieldSources?.taskType} />
                  <select
                    value={line.taskType}
                    onChange={(e) =>
                      updateLine(line.id, {
                        taskType: e.target.value as TaskType,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  >
                    {TaskTypeSchema.options.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Quality requirement
                  <FieldBadge source={line.fieldSources?.qualityRequirement} />
                  <select
                    value={line.qualityRequirement}
                    onChange={(e) =>
                      updateLine(line.id, {
                        qualityRequirement: e.target
                          .value as QualityRequirement,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  >
                    {QualityRequirementSchema.options.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Repeated prefix (%)
                  <FieldBadge source={line.fieldSources?.repeatedPrefixShare} />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={line.repeatedPrefixPct}
                    onChange={(e) =>
                      updateLine(line.id, {
                        repeatedPrefixPct: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>

                <label className="block text-xs font-medium text-zinc-700">
                  Can wait 24h (%)
                  <FieldBadge
                    source={line.fieldSources?.waitTolerant24hShare}
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={line.waitTolerant24hPct}
                    onChange={(e) =>
                      updateLine(line.id, {
                        waitTolerant24hPct: Number(e.target.value) || 0,
                      })
                    }
                    className="mt-1 w-full rounded border border-zinc-300 px-2.5 py-1.5 text-sm text-zinc-900"
                  />
                </label>
              </div>

              {lines.length > 1 ? (
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeLine(line.id)}
                    className="text-xs font-medium text-red-700 hover:underline"
                  >
                    Remove line
                  </button>
                </div>
              ) : null}
            </fieldset>
          ))}
        </div>
      </section>
    </div>
  );
}
