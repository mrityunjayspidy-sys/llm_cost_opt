import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

export const LEAD_IP_LIMIT_PER_MIN = 5;

// STUB: Process-local fallback used ONLY when UPSTASH_REDIS_REST_URL /
// UPSTASH_REDIS_REST_TOKEN are unset in local dev or tests without mocks.
const localLeadIpHits = new Map<string, number[]>();

export function resetLocalLeadRateLimitForTests(): void {
  localLeadIpHits.clear();
}

export async function checkLeadRateLimit(
  ip: string,
  limiterOverride?: (targetIp: string) => Promise<{ success: boolean }>,
): Promise<{ success: boolean }> {
  if (limiterOverride) {
    return limiterOverride(ip);
  }

  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    const redis = new Redis({ url, token });
    const ratelimit = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(LEAD_IP_LIMIT_PER_MIN, "1 m"),
      prefix: "llm-cost-opt:lead:ip",
    });
    return ratelimit.limit(ip);
  }

  const now = Date.now();
  const windowStart = now - 60_000;
  const recent = (localLeadIpHits.get(ip) ?? []).filter((t) => t > windowStart);
  if (recent.length >= LEAD_IP_LIMIT_PER_MIN) {
    localLeadIpHits.set(ip, recent);
    return { success: false };
  }
  recent.push(now);
  localLeadIpHits.set(ip, recent);
  return { success: true };
}
