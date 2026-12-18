# Model Tiers

## Tier Definitions
- `flagship`: Frontier reasoning, coding, and complex multi-step agentic models.
- `mid-tier`: Balanced cost-to-quality models for general production chat, RAG, and summarisation.
- `smallest`: Ultra-low-cost, low-latency models for classification, extraction, and simple routing slices.

## Provider Lineup (Flagship / Mid-Tier / Smallest)
All 18 slots in `src/data/tiers.ts` (`openai`, `anthropic`, `google`, `mistral`, `deepseek`, `groq`) are currently `UNVERIFIED` and excluded from recommendations until official provider model docs and public benchmarks are opened in Chrome.

## Quality Benchmarks & Citations
- `UNVERIFIED`: No benchmark or leaderboard URL has been opened in Chrome yet.

## Judgment Calls
- `UNVERIFIED`: Any manual tier assignment once models are fetched will be labeled `JUDGMENT` with explicit rationale.
