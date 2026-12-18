# TODO Verify

Items marked `UNVERIFIED` in the codebase or documentation must be listed here with what needs verification before release.

- **Provider model catalog & pricing (`src/data/models.ts`, `PRICING_SOURCES.md`)**: Open official pricing pages in Chrome (`openai`, `anthropic`, `google`, `mistral`, `deepseek`, `groq`/`together`) to populate flagship, mid-tier, and smallest models with exact `modelId`, `inputPer1M`, `outputPer1M`, `cacheWritePer1M`, `cacheReadPer1M`, `batchDiscount`, `sourceUrl`, and `checkedOn`.
- **Quality tier placements (`MODEL_TIERS.md`)**: Verify each model's tier placement against public benchmarks/leaderboards/provider docs.
- **Per-provider batch + prompt-cache stacking (`src/lib/engine/policies.ts` `BATCH_CACHE_STACKING_BY_PROVIDER`)**: Currently marked `UNVERIFIED` and defaulted conservatively to `stacks: false` for all providers (`openai`, `anthropic`, `google`, `mistral`, `deepseek`, `groq`, `together`). Verify each provider's Batch API + Caching docs and cite doc URLs in `policies.ts`.
- **Intake call cost reservation (`src/lib/intake/guard.ts` `ESTIMATED_INTAKE_CALL_COST_USD`)**: Conservative `$0.01` upper-bound reservation is marked `UNVERIFIED` until Gemini 3.5 Flash-Lite pricing is verified in `src/data/models.ts`.
- **Local in-memory guard stub (`src/lib/intake/guard.ts`)**: When `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` are unset, a process-local `// STUB:` Map is used for dev/test; verify live Upstash Redis + Ratelimit once env vars are provisioned.
- **Local in-memory reports/leads/rate-limit stubs (`src/lib/reports/store.ts`, `src/lib/reports/rate-limit.ts`)**: When `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` or `UPSTASH_*` are unset, `// STUB:` process-local stores are used for dev/test; verify against live Supabase + Resend once provisioned.
