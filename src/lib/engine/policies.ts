import type {
  ModelTier,
  Provider,
  QualityRequirement,
  TaskType,
} from "./schemas";

// Tier allow-lists enforce that Lever 1 never violates user quality bounds.
export const ALLOWED_TIERS_BY_QUALITY: Readonly<
  Record<QualityRequirement, readonly ModelTier[]>
> = {
  "must stay frontier": ["flagship"],
  "good enough is fine": ["flagship", "mid-tier"],
  "cheapest that works": ["flagship", "mid-tier", "smallest"],
};

export interface EasySplitPolicy {
  readonly splitPct: number;
  readonly reason: string;
}

// Explicit deterministic routing assumptions so Lever 2 states both split % and rationale.
export const EASY_REQUEST_SPLIT_BY_TASK: Readonly<
  Record<TaskType, EasySplitPolicy>
> = {
  "classification/extraction": {
    splitPct: 40,
    reason:
      "Assumed 40% easy-request split: deterministic schema extraction and simple label cases route cleanly to a smallest-tier model.",
  },
  summarisation: {
    splitPct: 35,
    reason:
      "Assumed 35% easy-request split: short, low-ambiguity summaries can be handled by a smallest-tier model.",
  },
  chat: {
    splitPct: 30,
    reason:
      "Assumed 30% easy-request split: greeting, FAQ, and straightforward turns route to a smallest-tier model.",
  },
  "RAG/Q&A": {
    splitPct: 25,
    reason:
      "Assumed 25% easy-request split: single-chunk factual lookups route to a smallest-tier model while multi-hop synthesis stays on primary.",
  },
  "code generation": {
    splitPct: 15,
    reason:
      "Assumed 15% easy-request split: boilerplate edits and formatting route to a smallest-tier model while core logic stays on primary.",
  },
  agentic: {
    splitPct: 10,
    reason:
      "Assumed 10% easy-request split: simple tool-output formatting turns route to a smallest-tier model while planning stays on primary.",
  },
};

// First-use write plus 1% TTL refresh models periodic cache warmups without inflating tiny volumes.
export const CACHE_WRITE_REFRESH_RATIO = 0.01;

// Spec-mandated flat 20% discount applied after all per-request levers.
export const COMMITTED_CAPACITY_DISCOUNT = 0.2;

export const HIGH_SAVINGS_THRESHOLD_USD = 1000;
export const LOW_SAVINGS_THRESHOLD_USD = 50;

export interface BatchCacheStackingRule {
  readonly stacks: boolean;
  readonly verificationNote: string;
}

// UNVERIFIED: Per-provider batch + prompt-cache stacking policies must be checked
// on each provider's official Batch & Caching documentation in a browser session.
// Defaulting conservatively to `false` (no stacking) prevents inventing unverified discounts.
export const BATCH_CACHE_STACKING_BY_PROVIDER: Readonly<
  Record<Provider, BatchCacheStackingRule>
> = {
  openai: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify OpenAI Batch API + Prompt Caching discount stacking on platform.openai.com/docs.",
  },
  anthropic: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify Anthropic Message Batches + Prompt Caching stacking on docs.anthropic.com.",
  },
  google: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify Gemini Batch API + Context Caching stacking on ai.google.dev/gemini-api/docs.",
  },
  mistral: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify Mistral Batch + Prefix Caching availability and stacking on docs.mistral.ai.",
  },
  deepseek: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify DeepSeek off-peak/batch + Context Caching stacking on api-docs.deepseek.com.",
  },
  groq: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify Groq Batch + Prompt Caching availability and stacking on console.groq.com/docs.",
  },
  together: {
    stacks: false,
    verificationNote:
      "UNVERIFIED: verify Together Batch + Prompt Caching availability and stacking on docs.together.ai.",
  },
};
