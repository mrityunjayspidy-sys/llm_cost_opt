import { findModelInCatalog, MODEL_CATALOG } from "@/data/models";
import type { ModelPricing } from "@/lib/engine";
import {
  RawIntakeResponseSchema,
  type ValidatedIntakeLine,
} from "./schemas";

export type IntakeValidationOutcome =
  | {
      ok: true;
      lines: ValidatedIntakeLine[];
      modelCatalogEmpty: boolean;
    }
  | {
      ok: false;
      code: "invalid_json" | "schema_error";
      reason: string;
    };

/**
 * Parses raw LLM JSON text, enforces Zod bounds/enums, and verifies each
 * extracted model against `src/data/models.ts` (flagging unknown models explicitly
 * instead of silently accepting unverified IDs).
 */
export function parseAndValidateIntakeJson(
  rawText: string,
  catalog: readonly ModelPricing[] = MODEL_CATALOG,
): IntakeValidationOutcome {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    return {
      ok: false,
      code: "invalid_json",
      reason:
        "AI intake returned malformed JSON. Please review or fill in the manual form below.",
    };
  }

  const parsed = RawIntakeResponseSchema.safeParse(parsedJson);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const detail = firstIssue
      ? `${firstIssue.path.join(".") || "payload"}: ${firstIssue.message}`
      : "Schema validation failed.";
    return {
      ok: false,
      code: "schema_error",
      reason: `AI intake output failed validation (${detail}). Please use the manual form below.`,
    };
  }

  const modelCatalogEmpty = catalog.length === 0;
  const lines: ValidatedIntakeLine[] = parsed.data.lines.map((line, idx) => {
    const matched = findModelInCatalog(line.modelId, line.provider, catalog);
    if (matched) {
      return {
        ...line,
        id: `intake-line-${idx + 1}`,
        modelStatus: "known",
      };
    }

    return {
      ...line,
      id: `intake-line-${idx + 1}`,
      modelStatus: "unknown",
      modelWarning: modelCatalogEmpty
        ? `Model "${line.modelId}" flagged unknown (verified catalog in src/data/models.ts is not yet populated).`
        : `Model "${line.modelId}" for provider "${line.provider}" is not in the verified catalog (src/data/models.ts). Select a known model before calculating.`,
    };
  });

  return {
    ok: true,
    lines,
    modelCatalogEmpty,
  };
}
