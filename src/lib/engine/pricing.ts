import {
  CACHE_WRITE_REFRESH_RATIO,
  COMMITTED_CAPACITY_DISCOUNT,
} from "./policies";
import type { ModelPricing } from "./schemas";

export interface TrafficSlice {
  readonly model: ModelPricing;
  readonly requestsPerMonth: number;
  readonly avgInputTokens: number;
  readonly avgOutputTokens: number;
  readonly uncachedInputCostUsd: number;
  readonly cachedPrefixCostUsd: number;
  readonly nonPrefixInputCostUsd: number;
  readonly cachingApplied: boolean;
  readonly outputCostUsd: number;
  readonly totalCostUsd: number;
}

/** Computes raw monthly token cost for a model before caching, batch, or committed discounts. */
export function computeRawMonthlyCost(
  requestsPerMonth: number,
  avgInputTokens: number,
  avgOutputTokens: number,
  model: ModelPricing,
): number {
  const inputCost =
    ((requestsPerMonth * avgInputTokens) / 1_000_000) * model.inputPer1M;
  const outputCost =
    ((requestsPerMonth * avgOutputTokens) / 1_000_000) * model.outputPer1M;
  return inputCost + outputCost;
}

export function createTrafficSlice(
  requestsPerMonth: number,
  avgInputTokens: number,
  avgOutputTokens: number,
  model: ModelPricing,
): TrafficSlice {
  const inputCostUsd =
    ((requestsPerMonth * avgInputTokens) / 1_000_000) * model.inputPer1M;
  const outputCostUsd =
    ((requestsPerMonth * avgOutputTokens) / 1_000_000) * model.outputPer1M;

  return {
    model,
    requestsPerMonth,
    avgInputTokens,
    avgOutputTokens,
    uncachedInputCostUsd: inputCostUsd,
    cachedPrefixCostUsd: 0,
    nonPrefixInputCostUsd: inputCostUsd,
    cachingApplied: false,
    outputCostUsd,
    totalCostUsd: inputCostUsd + outputCostUsd,
  };
}

/**
 * Applies prompt caching to the resulting slice only, charging a first-use
 * cache write (plus periodic TTL refreshes) at `cacheWritePer1M` (or base input rate)
 * and cache reads at `cacheReadPer1M`. Skips caching if it does not reduce cost.
 */
export function applyCachingToSlice(
  slice: TrafficSlice,
  repeatedPrefixPct: number,
): TrafficSlice {
  if (
    repeatedPrefixPct <= 0 ||
    slice.requestsPerMonth <= 0 ||
    slice.avgInputTokens <= 0 ||
    slice.model.cacheReadPer1M === undefined
  ) {
    return slice;
  }

  const prefixShare = repeatedPrefixPct / 100;
  const prefixTokensPerReq = slice.avgInputTokens * prefixShare;
  const nonPrefixTokensPerReq = slice.avgInputTokens * (1 - prefixShare);

  // At least 1 request must pay the cold cache write on first use.
  const writeRequests = Math.min(
    slice.requestsPerMonth,
    Math.max(1, Math.floor(slice.requestsPerMonth * CACHE_WRITE_REFRESH_RATIO)),
  );
  const readRequests = slice.requestsPerMonth - writeRequests;
  const writeRatePer1M = slice.model.cacheWritePer1M ?? slice.model.inputPer1M;

  const cachedPrefixCostUsd =
    ((writeRequests * prefixTokensPerReq) / 1_000_000) * writeRatePer1M +
    ((readRequests * prefixTokensPerReq) / 1_000_000) *
      slice.model.cacheReadPer1M;
  const nonPrefixInputCostUsd =
    ((slice.requestsPerMonth * nonPrefixTokensPerReq) / 1_000_000) *
    slice.model.inputPer1M;

  const newInputCost = cachedPrefixCostUsd + nonPrefixInputCostUsd;
  if (newInputCost >= slice.uncachedInputCostUsd) {
    return slice;
  }

  return {
    ...slice,
    cachedPrefixCostUsd,
    nonPrefixInputCostUsd,
    cachingApplied: true,
    totalCostUsd: newInputCost + slice.outputCostUsd,
  };
}

/**
 * Applies batch discounting strictly to the wait-tolerant share of traffic.
 * When a provider does not stack batch + cache, the cached prefix on the batch
 * share pays the lower of its cached cost or batch-discounted uncached cost,
 * never both discounts stacked together.
 */
export function applyBatchToSlice(
  slice: TrafficSlice,
  waitTolerant24hPct: number,
  repeatedPrefixPct: number,
  batchAndCacheStack: boolean,
): TrafficSlice {
  const discount = slice.model.batchDiscount;
  if (
    waitTolerant24hPct <= 0 ||
    slice.requestsPerMonth <= 0 ||
    discount === undefined ||
    discount <= 0
  ) {
    return slice;
  }

  const waitShare = waitTolerant24hPct / 100;
  const nonPrefixSaving = slice.nonPrefixInputCostUsd * waitShare * discount;
  const outputSaving = slice.outputCostUsd * waitShare * discount;

  let prefixSaving = 0;
  if (slice.cachingApplied) {
    if (batchAndCacheStack) {
      prefixSaving = slice.cachedPrefixCostUsd * waitShare * discount;
    } else {
      const uncachedPrefixOnWaitShare =
        slice.uncachedInputCostUsd * (repeatedPrefixPct / 100) * waitShare;
      const batchOnlyPrefixOnWaitShare =
        uncachedPrefixOnWaitShare * (1 - discount);
      const cachedPrefixOnWaitShare = slice.cachedPrefixCostUsd * waitShare;
      prefixSaving = Math.max(
        0,
        cachedPrefixOnWaitShare - batchOnlyPrefixOnWaitShare,
      );
    }
  }

  const totalSaving = nonPrefixSaving + outputSaving + prefixSaving;
  return {
    ...slice,
    totalCostUsd: Math.max(0, slice.totalCostUsd - totalSaving),
  };
}

export function applyCommittedCapacityDiscount(
  costUsd: number,
  enabled: boolean,
): number {
  if (!enabled || costUsd <= 0) {
    return costUsd;
  }
  return Math.max(0, costUsd * (1 - COMMITTED_CAPACITY_DISCOUNT));
}
