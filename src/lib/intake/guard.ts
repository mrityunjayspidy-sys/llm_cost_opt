import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export const DEFAULT_DAILY_SPEND_CAP_USD = 5;
export const INTAKE_IP_LIMIT_PER_MIN = 10;

// UNVERIFIED conservative upper-bound reservation per intake call until
// Gemini 3.5 Flash-Lite token rates are verified via Chrome in src/data/models.ts.
export const ESTIMATED_INTAKE_CALL_COST_USD = 0.01;

export interface IntakeGuardDeps {
  limitIp?: (ip: string) => Promise<{ success: boolean }>;
  reserveDailySpend?: (
    dateKey: string,
    estimatedCostUsd: number,
    dailyCapUsd: number,
  ) => Promise<{ allowed: boolean; totalUsd: number }>;
  dailyCapUsd?: number;
  estimatedCallCostUsd?: number;
  now?: () => Date;
}

export type GuardOutcome =
  | { allowed: true; estimatedCallCostUsd: number; totalSpendTodayUsd: number }
  | {
      allowed: false;
      status: 200 | 429;
      reason: string;
      kind: "rate_limit" | "spend_cap";
    };

// STUB: Process-local fallback used ONLY when UPSTASH_REDIS_REST_URL /
// UPSTASH_REDIS_REST_TOKEN are unset in local dev or tests without mocks.
const localIpHits = new Map<string, number[]>();
const localDailySpendUsd = new Map<string, number>();

export function resetLocalIntakeGuardForTests(): void {
  localIpHits.clear();
  localDailySpendUsd.clear();
}

export function extractClientIp(headers: Headers): string {
  const forwardedFor = headers.get("x-forwarded-for");
  if (forwardedFor) {
    const first = forwardedFor.split(",")[0]?.trim();
    if (first) {
      return first;
    }
  }
  const realIp = headers.get("x-real-ip")?.trim();
  return realIp || "127.0.0.1";
}

function getUtcDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function parseDailyCapUsd(): number {
  const raw = process.env.LLM_DAILY_SPEND_CAP_USD;
  if (!raw) {
    return DEFAULT_DAILY_SPEND_CAP_USD;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_DAILY_SPEND_CAP_USD;
  }
  return Math.min(parsed, DEFAULT_DAILY_SPEND_CAP_USD);
}

function createUpstashClients(): {
  ratelimit: Ratelimit;
  redis: Redis;
} | null {
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    return null;
  }

  const redis = new Redis({ url, token });
  const ratelimit = new Ratelimit({
    redis,
    limiter: Ratelimit.slidingWindow(INTAKE_IP_LIMIT_PER_MIN, "1 m"),
    prefix: "llm-cost-opt:intake:ip",
  });
  return { ratelimit, redis };
}

async function localLimitIp(
  ip: string,
  nowMs: number,
): Promise<{ success: boolean }> {
  const windowStart = nowMs - 60_000;
  const recent = (localIpHits.get(ip) ?? []).filter((t) => t > windowStart);
  if (recent.length >= INTAKE_IP_LIMIT_PER_MIN) {
    localIpHits.set(ip, recent);
    return { success: false };
  }
  recent.push(nowMs);
  localIpHits.set(ip, recent);
  return { success: true };
}

async function localReserveDailySpend(
  dateKey: string,
  estimatedCostUsd: number,
  dailyCapUsd: number,
): Promise<{ allowed: boolean; totalUsd: number }> {
  const key = `llm-cost-opt:intake:spend:${dateKey}`;
  const current = localDailySpendUsd.get(key) ?? 0;
  const next = current + estimatedCostUsd;
  if (next > dailyCapUsd + 1e-9) {
    return { allowed: false, totalUsd: current };
  }
  localDailySpendUsd.set(key, next);
  return { allowed: true, totalUsd: next };
}

async function redisReserveDailySpend(
  redis: Redis,
  dateKey: string,
  estimatedCostUsd: number,
  dailyCapUsd: number,
): Promise<{ allowed: boolean; totalUsd: number }> {
  const key = `llm-cost-opt:intake:spend:${dateKey}`;
  const updated = await redis.incrbyfloat(key, estimatedCostUsd);
  // Keep daily counters for 48h to bridge UTC midnight cleanly.
  await redis.expire(key, 172_800);
  if (updated > dailyCapUsd + 1e-9) {
    const rolledBack = await redis.incrbyfloat(key, -estimatedCostUsd);
    return { allowed: false, totalUsd: Math.max(0, rolledBack) };
  }
  return { allowed: true, totalUsd: updated };
}

/**
 * Enforces per-IP sliding-window rate limit and atomic daily USD spend cap
 * before invoking the server-side LLM.
 */
export async function checkIntakeGuard(
  ip: string,
  deps: IntakeGuardDeps = {},
): Promise<GuardOutcome> {
  const now = deps.now ? deps.now() : new Date();
  const dateKey = getUtcDateKey(now);
  const dailyCapUsd = deps.dailyCapUsd ?? parseDailyCapUsd();
  const estimatedCallCostUsd =
    deps.estimatedCallCostUsd ?? ESTIMATED_INTAKE_CALL_COST_USD;

  const upstash =
    deps.limitIp && deps.reserveDailySpend ? null : createUpstashClients();

  const limitIp =
    deps.limitIp ??
    (upstash
      ? (targetIp: string) => upstash.ratelimit.limit(targetIp)
      : (targetIp: string) => localLimitIp(targetIp, now.getTime()));

  const rateResult = await limitIp(ip);
  if (!rateResult.success) {
    return {
      allowed: false,
      status: 429,
      kind: "rate_limit",
      reason:
        "Too many AI intake requests from your IP. Please wait a minute or enter your workload manually below.",
    };
  }

  const reserveDailySpend =
    deps.reserveDailySpend ??
    (upstash
      ? (dKey: string, cost: number, cap: number) =>
          redisReserveDailySpend(upstash.redis, dKey, cost, cap)
      : localReserveDailySpend);

  const spendResult = await reserveDailySpend(
    dateKey,
    estimatedCallCostUsd,
    dailyCapUsd,
  );
  if (!spendResult.allowed) {
    return {
      allowed: false,
      status: 200,
      kind: "spend_cap",
      reason: `Daily AI intake budget ($${dailyCapUsd.toFixed(2)}/day) has been reached. Please use the manual workload form below.`,
    };
  }

  return {
    allowed: true,
    estimatedCallCostUsd,
    totalSpendTodayUsd: spendResult.totalUsd,
  };
}
