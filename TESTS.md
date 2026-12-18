# Tests

## Test Strategy
Unit and component tests run via Vitest (`npm test`, configured in `vitest.config.mts`). Deterministic engine tests pass synthetic `ModelPricing` fixtures into pure functions in `src/lib/engine` so pricing math is verified independently of external APIs or catalog updates.

## Catalog & Tier Verification Tests (Component 2)
- `src/data/__tests__/catalog.test.ts` (`npm test` — 2 tests):
  1. Verifies all 18 provider×tier slots in `RAW_MODEL_CATALOG` / `MODEL_TIER_PLACEMENTS` are marked `UNVERIFIED` and excluded from `MODEL_CATALOG`.
  2. Verifies `partitionCatalog` admits entries with verified prices and verified tiers, omits `"UNVERIFIED"` optional cache/batch fields, and excludes entries with unverified prices or missing tier placements.

## Deterministic Engine Tests
- Test file: `src/lib/engine/__tests__/engine.test.ts`
- Run command: `npm test` (or `npx vitest run src/lib/engine/__tests__/engine.test.ts`)
- Covered cases (6 tests):
  1. `(a)` Base monthly cost math verified against hand-computed expected values.
  2. `(b)` Quality-tier enforcement across `"must stay frontier"`, `"good enough is fine"`, and `"cheapest that works"`.
  3. `(c)` Replaced model receives zero caching savings from the previous model, first-use cache writes + 1% TTL refreshes are charged, and single-request cache-write cost penalty is skipped.
  4. `(d)` Anti-double-counting invariant: sequential `monthlySavingsUsd <= sum(standalone lever savings)` and `optimizedMonthlyUsd >= 0`.
  5. `(e)` `0%` and `100%` wait-tolerant batch shares, plus per-provider `batch + cache` non-stacking vs stacking behavior.
  6. `(f)` Honest `< $50/mo` (`"already_efficient"`) and `> $1,000/mo` (`"high_savings"`) classifications without inventing savings.

## Intake & Zod Validation Tests
- Test file: `src/lib/intake/__tests__/intake.test.ts`
- Run command: `npm test` (or `npx vitest run src/lib/intake/__tests__/intake.test.ts`)
- Covered cases (6 tests):
  1. Malformed JSON from LLM returns `{ fallback: true }` cleanly.
  2. Out-of-range values (0 tokens, share > 1) fail Zod validation and return `{ fallback: true }`.
  3. Model lookup against `src/data/models.ts` flags unknown models (`modelStatus: "unknown"`) while preserving `stated` vs `inferred` provenance.
  4. Rejects input > 1,500 characters (`400`, `{ fallback: true }`).
  5. Enforces daily spend cap (`{ fallback: true, reason }`) and per-IP rate limit (`429`, `{ fallback: true }`).
  6. Enforces timeout abort (`{ fallback: true }`) and verifies stripped JSON schema compatibility.
- Smoke test in `src/app/__tests__/smoke.test.tsx` (`zod` + home page render).

## API & Abuse Protection Tests
- `src/lib/reports/__tests__/reports.test.ts` (`npm test` — 2 tests):
  1. Verifies `POST /api/reports` creates PII-free `PublicReport` JSON and `/r/[id]` `generateMetadata` emits `twitter: { card: "summary_large_image" }` and savings title.
  2. Verifies `POST /api/leads` stores lead PII separately from `reports`, triggers email delivery with `/r/[id]`, and enforces rate limiting (`429`).
- `src/lib/pricing-refresh/__tests__/refresh-prices.test.ts` (`npm test` — 3 tests):
  1. Parses provider URLs from fixture `PRICING_SOURCES.md` without inventing missing sections.
  2. Strips HTML, validates extracted JSON with Zod, and flags hallucinated prices absent from fetched page text.
  3. Flags `>50%` price changes and models missing from fetched pages, and renders the diff table.

## UI & Accessibility Checks
- `src/components/__tests__/workload-ui.test.tsx` (`npm test` — 2 tests):
  1. Verifies accessible form labels, `localStorage` persistence across remount, deterministic calculation, Recharts lever chart + screen-reader table, Meterline CTA (`> $1,000/mo`), and lead capture form.
  2. Verifies honest `< $50/mo` already-efficient notice and `"Tell me when model prices drop"` signup heading.

## Lighthouse Mobile Results
