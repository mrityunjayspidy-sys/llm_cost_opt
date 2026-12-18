import { GoogleGenAI } from "@google/genai";
import { INTAKE_JSON_SCHEMA, INTAKE_SYSTEM_PROMPT } from "./prompt";

export const INTAKE_TIMEOUT_MS = 8_000;
export const DEFAULT_INTAKE_MODEL = "gemini-3.5-flash-lite";

export type IntakeLlmResult =
  | { ok: true; rawText: string }
  | { ok: false; code: "missing_key" | "timeout" | "upstream_error"; reason: string };

export interface IntakeLlmCaller {
  (promptText: string, signal: AbortSignal): Promise<string>;
}

function getApiKey(): string | undefined {
  return (
    process.env.LLM_INTAKE_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    undefined
  );
}

export function createGeminiIntakeCaller(apiKey: string): IntakeLlmCaller {
  const client = new GoogleGenAI({ apiKey });
  const model = process.env.LLM_INTAKE_MODEL || DEFAULT_INTAKE_MODEL;

  return async (promptText: string, signal: AbortSignal): Promise<string> => {
    const interaction = await client.interactions.create(
      {
        model,
        input: promptText,
        system_instruction: INTAKE_SYSTEM_PROMPT,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: INTAKE_JSON_SCHEMA,
        },
        generation_config: {
          max_output_tokens: 1500,
        },
      },
      {
        timeout_ms: INTAKE_TIMEOUT_MS,
        signal,
      },
    );
    return interaction.output_text ?? "";
  };
}

/**
 * Calls the intake LLM server-side with structured JSON output and an 8s timeout.
 * Never throws; maps timeouts, missing keys, and SDK failures into clean fallback states.
 */
export async function invokeIntakeLlm(
  promptText: string,
  customCaller?: IntakeLlmCaller,
  timeoutMs: number = INTAKE_TIMEOUT_MS,
): Promise<IntakeLlmResult> {
  let caller = customCaller;
  if (!caller) {
    const apiKey = getApiKey();
    if (!apiKey) {
      return {
        ok: false,
        code: "missing_key",
        reason:
          "AI intake is unavailable because no server LLM API key is configured. Please fill in the manual workload form below.",
      };
    }
    caller = createGeminiIntakeCaller(apiKey);
  }

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        controller.abort(new Error("Intake LLM request timed out"));
        reject(new Error("TIMEOUT"));
      }, timeoutMs);
    });

    const rawText = await Promise.race([
      caller(promptText, controller.signal),
      timeoutPromise,
    ]);

    return { ok: true, rawText };
  } catch (error) {
    const isAbortOrTimeout =
      controller.signal.aborted ||
      (error instanceof Error &&
        (error.message === "TIMEOUT" || error.name === "AbortError"));
    if (isAbortOrTimeout) {
      return {
        ok: false,
        code: "timeout",
        reason:
          "AI intake timed out after 8 seconds. Please enter your workload manually below.",
      };
    }

    return {
      ok: false,
      code: "upstream_error",
      reason:
        "AI intake could not parse your description right now. Please enter your workload manually below.",
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
