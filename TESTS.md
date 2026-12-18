# Tests

## Test Strategy
Unit and component tests run via Vitest (`npm test`, configured in `vitest.config.mts`). Deterministic engine tests pass synthetic `ModelPricing` fixtures into pure functions in `src/lib/engine` so pricing math is verified independently of external APIs or catalog updates.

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
- Smoke test in `src/app/__tests__/smoke.test.tsx` (`zod` + starter page render). Intake tests to be added with `src/lib/intake`.

## API & Abuse Protection Tests

## UI & Accessibility Checks

## Lighthouse Mobile Results
