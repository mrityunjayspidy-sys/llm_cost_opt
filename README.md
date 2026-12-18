# LLM Cost Optimizer

## Overview
Free, deterministic LLM spend optimization calculator. Users describe their LLM workloads in plain English (optional AI intake) or in a multi-line manual form, review and edit every inferred value, and receive a deterministic 5-lever optimization breakdown, Recharts contribution chart, top-3 model alternatives per line, and a shareable `/r/[id]` report.

## Features
- **Plain-English Intake (`POST /api/intake`)**: Server-side Gemini structured JSON extraction (`store: false`, 8s timeout, Zod validation, `models.ts` check, per-field `"stated" | "inferred"` provenance) with automatic manual-form fallback on failure, timeout, rate limit, or daily spend cap (`$5/day`).
- **Deterministic 5-Lever Cost Engine (`src/lib/engine`)**: Pure TypeScript, sequential anti-double-counting pipeline:
  1. Model switch / downgrade within the user's quality tier
  2. Easy-request routing (with explicit task split % + rationale)
  3. Prompt caching on the resulting model only (including first-use cache writes)
  4. 24h batch discounting on the wait-tolerant share (respecting per-provider stacking rules)
  5. Flat 20% committed capacity discount on the post-lever total (explicitly disclosed)
- **Results & Honest Thresholds**:
  - Savings `> $1,000/mo` → Meterline CTA
  - Savings `< $50/mo` → honest "already efficient" assessment + price-drop alert signup
- **Lead Capture & Public Shareable Reports (`/r/[id]`)**:
  - `reports` (`id, public_json`) and `leads` (`report_id, email, company, role, spend_band`) stored in separate Supabase tables so public `/r/[id]` pages never contain PII.
  - Dynamic Open Graph PNG (`opengraph-image.tsx`) and Twitter `summary_large_image` metadata showing the savings figure.
  - Transactional email via Resend with the shareable report link.

## Tech Stack
- Next.js App Router (`16.5.3`), React 19, TypeScript (`strict: true`), Tailwind CSS v4
- Zod (`^4.6.7`), Recharts (`3.11.3`), Vitest (`^5.1.2`)
- `@google/genai`, `@upstash/redis`, `@upstash/ratelimit`, `@supabase/supabase-js`, `resend`

## Local Setup
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and configure the environment variables below.
3. Apply `supabase/schema.sql` to your Supabase Postgres database (enables separate `reports` and `leads` tables with RLS).
4. Start the development server:
   ```bash
   npm run dev
   ```

## Environment Variables
All secrets remain server-side only (never exposed to the client bundle except `NEXT_PUBLIC_APP_URL`). See [`.env.example`](.env.example).

| Variable | Required | Scope | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_APP_URL` | Yes (prod) | Public URL | Canonical origin for `metadataBase`, Open Graph tags, and emailed `/r/[id]` report links (defaults to request origin or `http://localhost:3000`). |
| `LLM_INTAKE_PROVIDER` | Optional | Server-only | Intake provider identifier (`gemini`). |
| `LLM_INTAKE_MODEL` | Optional | Server-only | Gemini model ID for intake (defaults to `gemini-3.5-flash-lite`). |
| `LLM_INTAKE_API_KEY` | For AI intake | Server-only | Server-side Gemini API key (also falls back to `GEMINI_API_KEY` / `GOOGLE_API_KEY`). If unset, `/api/intake` returns `{ fallback: true }` cleanly. |
| `LLM_DAILY_SPEND_CAP_USD` | Optional | Server-only | Hard daily intake spend cap in USD (clamped at `$5` max). |
| `UPSTASH_REDIS_REST_URL` | For Redis | Server-only | Upstash Redis REST URL for per-IP rate limiting (`/api/intake`, `/api/leads`, `/api/reports`) and daily LLM spend counter. |
| `UPSTASH_REDIS_REST_TOKEN` | For Redis | Server-only | Upstash Redis REST token. |
| `SUPABASE_URL` | For DB | Server-only | Supabase project URL for `reports` and `leads` tables. |
| `SUPABASE_SERVICE_ROLE_KEY` | For DB | Server-only | Supabase service-role key (server-side API routes and `/r/[id]` SSR only; never expose to client). |
| `RESEND_API_KEY` | For email | Server-only | Resend API key for transactional report link emails. |
| `RESEND_FROM_EMAIL` | For email | Server-only | Verified sender address used by Resend (e.g. `LLM Cost Optimizer <reports@yourdomain.com>`). |

## Scripts
- `npm run dev` — Start local Next.js dev server
- `npm run build` — Production build
- `npm run lint` — ESLint checks
- `npm run typecheck` — `tsc --noEmit`
- `npm test` — Run Vitest test suite once

## Deployment
1. Provision Supabase (`supabase/schema.sql`), Upstash Redis, Resend verified sender domain, and Gemini API key.
2. Set all server-side environment variables in Vercel / hosting provider.
3. Deploy Next.js App Router (`npm run build`).

## Documentation Index
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [ASSUMPTIONS.md](ASSUMPTIONS.md)
- [PRICING_SOURCES.md](PRICING_SOURCES.md)
- [MODEL_TIERS.md](MODEL_TIERS.md)
- [PROMPTS.md](PROMPTS.md)
- [TESTS.md](TESTS.md)
- [TODO_VERIFY.md](TODO_VERIFY.md)
