# Prompts

## Plain-English Workload Intake Prompt
Defined in `src/lib/intake/prompt.ts` (`INTAKE_SYSTEM_PROMPT`):

```text
You extract structured LLM workload specifications from a user's plain-English description.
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
8. Never invent nonexistent fields or negative numbers.
```

### Rationale
- **Single-purpose extraction**: The LLM is used strictly to turn messy prose into an editable draft (`lines[]`); zero cost math or model recommendations happen in the prompt.
- **Explicit `fieldSources` map**: Requiring `"stated" | "inferred"` on every field forces the UI to highlight AI guesses so the user reviews and corrects them before running the deterministic engine.
- **0–1 shares vs 0–100 percentages**: Normalized shares (`0..1`) reduce unit confusion inside structured output, then map cleanly to `WorkloadLine` percentages (`0..100`) in `intakeLineToWorkloadLine`.

## JSON Output Contract
Enforced via `@google/genai` `interactions.create` with:
- `store: false`
- `response_format: { type: "text", mime_type: "application/json", schema: INTAKE_JSON_SCHEMA }` (generated from `z.toJSONSchema(RawIntakeResponseSchema)` with `$schema` and `additionalProperties` stripped for Gemini's subset JSON Schema validator).
- Server-side Zod validation (`RawIntakeResponseSchema` in `src/lib/intake/schemas.ts`):
  - `lines`: 1–20 items
  - `provider`: enum (`openai | anthropic | google | mistral | deepseek | groq | together`)
  - `modelId`: trimmed non-empty string checked against `src/data/models.ts` (`MODEL_CATALOG`); missing models are flagged `modelStatus: "unknown"` with `modelWarning`
  - `requestsPerMonth`: integer `1..1,000,000,000`
  - `avgInputTokens`, `avgOutputTokens`: integer `1..2,000,000`
  - `taskType`: enum (`chat | classification/extraction | summarisation | code generation | RAG/Q&A | agentic`)
  - `qualityRequirement`: enum (`must stay frontier | good enough is fine | cheapest that works`)
  - `repeatedPrefixShare`, `waitTolerant24hShare`: finite number `0..1`
  - `fieldSources`: `"stated" | "inferred"` for all 9 workload fields

## Fallback & Safety Rules
- **Input cap**: Max 1,500 characters (`MAX_INTAKE_CHARS = 1500`); longer inputs return HTTP 400 `{ fallback: true, reason }`.
- **Per-IP rate limit**: Upstash Ratelimit sliding window (`10 requests / 1 minute`) per client IP; returns HTTP 429 `{ fallback: true, reason }`.
- **Daily spend cap**: Atomic Redis `INCRBYFLOAT` reservation on `llm-cost-opt:intake:spend:YYYY-MM-DD` capped at `LLM_DAILY_SPEND_CAP_USD` (default `$5.00/day`); exceeded cap returns `{ fallback: true, reason }`.
- **8s timeout & strict validation**: `AbortController` + `timeout_ms: 8000`; any timeout, missing API key, malformed JSON, or Zod validation failure returns `{ fallback: true, reason }` so the UI renders a clear fallback alert and the manual form.

## What Didn't Work
_To be filled in by the student from real prompt-testing iterations._

## Prompt Change Log
- `v1`: Initial structured-output prompt with per-field `"stated" | "inferred"` provenance and 0–1 share bounds.
