import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import {
  ExtractedPricingPageSchema,
  type ExtractedModelPrice,
  type ExtractedPricingPage,
} from "./schemas";

export const PRICING_EXTRACTION_SYSTEM_PROMPT = `You extract LLM API pricing strictly from the provided webpage text.
CRITICAL RULES:
1. Extract ONLY models and prices explicitly present in the provided text.
2. NEVER use your own memory, training knowledge, or guesses for any price or model ID.
3. All prices must be USD per 1M tokens. Omit optional fields (cacheReadPer1M, cacheWritePer1M, batchDiscount) if not explicitly stated in the text.
4. batchDiscount must be a fractional discount between 0 and 1 (for example, "50% batch discount" -> 0.5). If the page lists batch token prices instead of a percentage, compute the fractional discount only if standard input price > 0, or omit batchDiscount.
5. Return strictly valid JSON matching the schema.`;

function stripUnsupportedJsonSchemaKeys(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(stripUnsupportedJsonSchemaKeys);
  }
  if (node !== null && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "$schema" || key === "additionalProperties") {
        continue;
      }
      out[key] = stripUnsupportedJsonSchemaKeys(value);
    }
    return out;
  }
  return node;
}

export const PRICING_EXTRACTION_JSON_SCHEMA = stripUnsupportedJsonSchemaKeys(
  z.toJSONSchema(ExtractedPricingPageSchema),
) as Record<string, unknown>;

/** Converts fetched HTML into clean visible text while stripping scripts/styles. */
export function htmlToReadableText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export interface PriceExtractionCaller {
  (pageText: string, sourceUrl: string): Promise<string>;
}

export function createGeminiPriceExtractionCaller(
  apiKey: string,
  model: string = process.env.LLM_INTAKE_MODEL || "gemini-3.5-flash-lite",
): PriceExtractionCaller {
  const client = new GoogleGenAI({ apiKey });

  return async (pageText: string, sourceUrl: string): Promise<string> => {
    const truncated = pageText.slice(0, 80_000);
    const interaction = await client.interactions.create(
      {
        model,
        system_instruction: PRICING_EXTRACTION_SYSTEM_PROMPT,
        input: `Source URL: ${sourceUrl}\n\nFetched Page Text:\n${truncated}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: PRICING_EXTRACTION_JSON_SCHEMA,
        },
        generation_config: {
          max_output_tokens: 4000,
        },
      },
      {
        timeout_ms: 15_000,
      },
    );
    return interaction.output_text ?? "";
  };
}

/**
 * Checks whether extracted numeric prices actually appear in the fetched page text
 * to catch potential LLM hallucinations from training memory.
 */
export function findUngroundedPriceFields(
  model: ExtractedModelPrice,
  pageText: string,
): string[] {
  const normalizedText = pageText.replace(/,/g, "");
  const ungrounded: string[] = [];

  const checks: Array<[string, number | undefined]> = [
    ["inputPer1M", model.inputPer1M],
    ["outputPer1M", model.outputPer1M],
    ["cacheReadPer1M", model.cacheReadPer1M],
    ["cacheWritePer1M", model.cacheWritePer1M],
  ];

  for (const [field, value] of checks) {
    if (value === undefined || value === 0) {
      continue;
    }
    const candidates = new Set<string>([
      String(value),
      value.toFixed(2),
      value.toFixed(3).replace(/0+$/, "").replace(/\.$/, ""),
    ]);
    const found = Array.from(candidates).some((token) =>
      normalizedText.includes(token),
    );
    if (!found) {
      ungrounded.push(
        `${field}=$${value} not found verbatim in fetched page text`,
      );
    }
  }

  return ungrounded;
}

export async function extractPricesFromPageText(
  pageText: string,
  sourceUrl: string,
  caller: PriceExtractionCaller,
): Promise<ExtractedPricingPage> {
  const rawJsonText = await caller(pageText, sourceUrl);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawJsonText);
  } catch {
    throw new Error(`Extractor returned invalid JSON for ${sourceUrl}`);
  }

  const validated = ExtractedPricingPageSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new Error(
      `Extractor output failed Zod validation for ${sourceUrl}: ${validated.error.issues[0]?.message ?? "invalid schema"}`,
    );
  }

  return validated.data;
}
