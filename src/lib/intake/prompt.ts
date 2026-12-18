import { z } from "zod";
import { RawIntakeResponseSchema } from "./schemas";

export const INTAKE_SYSTEM_PROMPT = `You extract structured LLM workload specifications from a user's plain-English description.
Return strictly valid JSON matching the requested schema. Do not include markdown fences or prose.

Extraction rules:
1. Split distinct use cases (e.g., a live chat bot vs a nightly batch job) into separate entries in "lines".
2. Allowed providers: "openai", "anthropic", "google", "mistral", "deepseek", "groq", "together".
3. Allowed taskType values: "chat", "classification/extraction", "summarisation", "code generation", "RAG/Q&A", "agentic".
4. Allowed qualityRequirement values: "must stay frontier", "good enough is fine", "cheapest that works".
5. Token counts ("avgInputTokens", "avgOutputTokens") and "requestsPerMonth" MUST be positive integers.
6. "repeatedPrefixShare" and "waitTolerant24hShare" MUST be numbers between 0 and 1 (e.g. 0.75 for 75%).
7. For "fieldSources", mark every single field on each line as "stated" ONLY if the user explicitly provided or named that value/concept, and "inferred" whenever you estimated or assumed it:
   - Example: "GPT-4-class" -> provider="openai" ("stated"), modelId="gpt-4o" ("inferred" unless exact ID given).
   - Example: "long system prompt" -> repeatedPrefixShare=0.6 ("inferred"), avgInputTokens=2500 ("inferred").
   - Example: "nightly job" -> waitTolerant24hShare=1 ("inferred").
   - Example: "40k chats a month" -> requestsPerMonth=40000 ("stated"), taskType="chat" ("stated").
8. Never invent nonexistent fields or negative numbers.`;

function stripUnsupportedJsonSchemaKeys(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map(stripUnsupportedJsonSchemaKeys);
  }
  if (node !== null && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      // Gemini Interactions TextResponseFormat.schema expects a subset of JSON Schema
      // without top-level $schema metadata.
      if (key === "$schema" || key === "additionalProperties") {
        continue;
      }
      out[key] = stripUnsupportedJsonSchemaKeys(value);
    }
    return out;
  }
  return node;
}

export const INTAKE_JSON_SCHEMA = stripUnsupportedJsonSchemaKeys(
  z.toJSONSchema(RawIntakeResponseSchema),
) as Record<string, unknown>;
