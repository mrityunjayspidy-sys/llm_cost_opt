# Assumptions

This file records explicit, one-line assumptions made where the project specification leaves a choice open.

- **Test runner non-interactive mode**: `npm test` runs `vitest run` so automated verification exits cleanly; `npm run test:watch` is provided for interactive development.
- **Typechecking command**: `npm run typecheck` runs `tsc --noEmit` with TypeScript `"strict": true`.
- **Easy-request routing splits (Lever 2)**: When `qualityRequirement` is `"good enough is fine"`, assumed easy-request splits routed to the cheapest `smallest`-tier model are: `classification/extraction` 40%, `summarisation` 35%, `chat` 30%, `RAG/Q&A` 25%, `code generation` 15%, `agentic` 10%; `"must stay frontier"` never routes down (0%).
- **First-use cache write frequency (Lever 3)**: Assumes 1% of monthly requests (minimum 1 request) incur cache write pricing (`cacheWritePer1M ?? inputPer1M`), with remaining requests reading from cache (`cacheReadPer1M`), and skips caching if total input cost does not decrease.
- **Batch + cache stacking default (Lever 4)**: Defaults conservatively to `stacks: false` per provider until verified in official provider docs so discounts are never over-counted.
- **Intake LLM provider & guard defaults**: `POST /api/intake` defaults to Gemini (`@google/genai` `interactions.create` with `gemini-3.5-flash-lite`, `store: false`, `timeout_ms: 8000`) and enforces a 10 req/min per-IP sliding window plus `$5.00/day` UTC spend cap (`llm-cost-opt:intake:spend:YYYY-MM-DD`).
