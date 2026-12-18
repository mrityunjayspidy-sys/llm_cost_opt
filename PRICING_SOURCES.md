# Pricing Sources

## Verification Policy
- Every price in `src/data/models.ts` must come from an official provider pricing page opened in Chrome (`sourceUrl` + `checkedOn` date recorded).
- Line format once verified:
  `- <model>: input $X / output $Y per 1M tokens — <URL> — checked <YYYY-MM-DD>`
  (plus `cache write $W / cache read $R per 1M` and `batch <discount>%` lines where documented).
- Any unverified slot is marked `UNVERIFIED` in `src/data/models.ts` and excluded from `MODEL_CATALOG`.

## OpenAI
- UNVERIFIED (awaiting browser verification — Chrome DevTools remote debugging was unavailable).

## Anthropic
- UNVERIFIED (awaiting browser verification — Chrome DevTools remote debugging was unavailable).

## Google Gemini
- UNVERIFIED (awaiting browser verification — Chrome DevTools remote debugging was unavailable).

## Mistral
- UNVERIFIED (awaiting browser verification — Chrome DevTools remote debugging was unavailable).

## DeepSeek
- UNVERIFIED (awaiting browser verification — Chrome DevTools remote debugging was unavailable).

## Hosted Open-Weight (Groq / Together)
- UNVERIFIED (awaiting browser verification — Chrome DevTools remote debugging was unavailable).

## Change Log
- `2026-12-18`: Initialized `src/data/models.ts` and `src/data/tiers.ts` with 18 `UNVERIFIED` slots excluded safely from `MODEL_CATALOG`.
