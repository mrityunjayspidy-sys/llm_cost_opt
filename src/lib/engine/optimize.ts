import {
  ALLOWED_TIERS_BY_QUALITY,
  BATCH_CACHE_STACKING_BY_PROVIDER,
  EASY_REQUEST_SPLIT_BY_TASK,
  HIGH_SAVINGS_THRESHOLD_USD,
  LOW_SAVINGS_THRESHOLD_USD,
} from "./policies";
import {
  applyBatchToSlice,
  applyCachingToSlice,
  applyCommittedCapacityDiscount,
  computeRawMonthlyCost,
  createTrafficSlice,
  type TrafficSlice,
} from "./pricing";
import {
  EngineOptionsSchema,
  WorkloadInputSchema,
  type EngineOptions,
  type LeverBreakdown,
  type LeverId,
  type LineOptimizationResult,
  type ModelOption,
  type ModelPricing,
  type ModelTier,
  type Provider,
  type RecommendationTier,
  type WorkloadInput,
  type WorkloadLine,
  type WorkloadOptimizationResult,
} from "./schemas";

const LEVER_LABELS: Readonly<Record<LeverId, string>> = {
  downgrade: "Model Switch / Downgrade",
  routing: "Easy-Request Routing",
  caching: "Prompt Caching",
  batch: "24h Batch Processing",
  committed_capacity: "Committed Capacity (20%)",
};

function findModelOrThrow(
  catalog: readonly ModelPricing[],
  provider: Provider,
  modelId: string,
): ModelPricing {
  const match = catalog.find(
    (entry) => entry.provider === provider && entry.modelId === modelId,
  );
  if (!match) {
    throw new Error(`Model not found in catalog: ${provider}/${modelId}`);
  }
  return match;
}

function pickCheapestModelInTiers(
  line: WorkloadLine,
  catalog: readonly ModelPricing[],
  allowedTiers: readonly ModelTier[],
): ModelPricing | undefined {
  const candidates = catalog.filter((m) => allowedTiers.includes(m.tier));
  if (candidates.length === 0) {
    return undefined;
  }

  return [...candidates].sort((a, b) => {
    const costA = computeRawMonthlyCost(
      line.requestsPerMonth,
      line.avgInputTokens,
      line.avgOutputTokens,
      a,
    );
    const costB = computeRawMonthlyCost(
      line.requestsPerMonth,
      line.avgInputTokens,
      line.avgOutputTokens,
      b,
    );
    if (costA !== costB) {
      return costA - costB;
    }
    return a.modelId.localeCompare(b.modelId);
  })[0];
}

function sumSlicesCost(slices: readonly TrafficSlice[]): number {
  return slices.reduce((sum, slice) => sum + slice.totalCostUsd, 0);
}

function resolveBatchCacheStack(
  provider: Provider,
  options: EngineOptions,
): boolean {
  const override = options.providerBatchCacheStack?.[provider];
  if (override !== undefined) {
    return override;
  }
  return BATCH_CACHE_STACKING_BY_PROVIDER[provider].stacks;
}

function buildTopModelOptions(
  line: WorkloadLine,
  catalog: readonly ModelPricing[],
  allowedTiers: readonly ModelTier[],
  resultingModelId: string,
): ModelOption[] {
  const candidates = catalog
    .filter((m) => allowedTiers.includes(m.tier))
    .map((model) => ({
      model,
      estimatedMonthlyCostUsd: computeRawMonthlyCost(
        line.requestsPerMonth,
        line.avgInputTokens,
        line.avgOutputTokens,
        model,
      ),
    }))
    .sort((a, b) => {
      if (a.estimatedMonthlyCostUsd !== b.estimatedMonthlyCostUsd) {
        return a.estimatedMonthlyCostUsd - b.estimatedMonthlyCostUsd;
      }
      return a.model.modelId.localeCompare(b.model.modelId);
    });

  return candidates.slice(0, 3).map(({ model, estimatedMonthlyCostUsd }) => {
    let tradeOff: string;
    if (model.modelId === line.modelId) {
      tradeOff = "Current baseline model; zero migration effort.";
    } else if (model.modelId === resultingModelId) {
      tradeOff = `Lowest-cost ${model.tier} option meeting your quality constraint.`;
    } else if (model.tier === "flagship") {
      tradeOff = "Frontier capability with higher per-token spend.";
    } else if (model.tier === "mid-tier") {
      tradeOff = "Balanced cost-to-quality trade-off vs flagship.";
    } else {
      tradeOff = "Lowest price tier; verify accuracy on complex prompts.";
    }

    return {
      provider: model.provider,
      modelId: model.modelId,
      displayName: model.displayName,
      tier: model.tier,
      estimatedMonthlyCostUsd,
      tradeOff,
    };
  });
}

function buildOneSentenceReason(
  line: WorkloadLine,
  originalModel: ModelPricing,
  resultingModel: ModelPricing,
  levers: readonly LeverBreakdown[],
  totalSavingsUsd: number,
): string {
  if (totalSavingsUsd <= 0.01) {
    return `${originalModel.displayName} is already the lowest-cost option for ${line.qualityRequirement} with no applicable caching or batch discounts.`;
  }

  const topLever = [...levers].sort((a, b) => b.savingsUsd - a.savingsUsd)[0];
  const topLabel = topLever?.label ?? "optimization";
  if (resultingModel.modelId !== originalModel.modelId) {
    return `Switching from ${originalModel.displayName} to ${resultingModel.displayName} and applying downstream levers saves $${totalSavingsUsd.toFixed(2)}/mo (largest driver: ${topLabel}).`;
  }
  return `Keeping ${originalModel.displayName} while applying ${topLabel.toLowerCase()} and remaining levers saves $${totalSavingsUsd.toFixed(2)}/mo.`;
}

/**
 * Optimizes a single workload line across the 5 ordered levers:
 * 1. Downgrade/switch within quality tier
 * 2. Easy-request routing
 * 3. Prompt caching on the resulting model(s) only
 * 4. 24h batch on wait-tolerant traffic
 * 5. Flat 20% committed capacity discount on post-lever total
 */
export function optimizeLine(
  rawLine: WorkloadLine,
  catalog: readonly ModelPricing[],
  rawOptions?: Partial<EngineOptions>,
): LineOptimizationResult {
  const line = WorkloadInputSchema.shape.lines.element.parse(rawLine);
  const options = EngineOptionsSchema.parse(rawOptions ?? {});

  const originalModel = findModelOrThrow(catalog, line.provider, line.modelId);
  const initialSlice = createTrafficSlice(
    line.requestsPerMonth,
    line.avgInputTokens,
    line.avgOutputTokens,
    originalModel,
  );
  const costBeforeL1 = initialSlice.totalCostUsd;

  // Lever 1: Downgrade / switch strictly inside allowed quality tiers.
  const allowedTiers = ALLOWED_TIERS_BY_QUALITY[line.qualityRequirement];
  const cheapestAllowed = pickCheapestModelInTiers(line, catalog, allowedTiers);
  let primaryModel = originalModel;
  let l1Slices: TrafficSlice[] = [initialSlice];

  if (cheapestAllowed) {
    const candidateCost = computeRawMonthlyCost(
      line.requestsPerMonth,
      line.avgInputTokens,
      line.avgOutputTokens,
      cheapestAllowed,
    );
    if (candidateCost < costBeforeL1) {
      primaryModel = cheapestAllowed;
      l1Slices = [
        createTrafficSlice(
          line.requestsPerMonth,
          line.avgInputTokens,
          line.avgOutputTokens,
          primaryModel,
        ),
      ];
    }
  }
  const costAfterL1 = sumSlicesCost(l1Slices);
  const l1Reason =
    primaryModel.modelId !== originalModel.modelId
      ? `Switched from ${originalModel.displayName} (${originalModel.tier}) to ${primaryModel.displayName} (${primaryModel.tier}) within "${line.qualityRequirement}".`
      : `Kept ${originalModel.displayName} because no cheaper model exists in allowed tier(s): ${allowedTiers.join(", ")}.`;

  // Lever 2: Route easy fraction to smallest tier only when quality allows non-frontier execution.
  let l2Slices: TrafficSlice[] = l1Slices;
  let routedEasyModel: ModelPricing | undefined;
  let routedEasySharePct = 0;
  let l2Reason: string;

  if (line.qualityRequirement === "must stay frontier") {
    l2Reason =
      "0% easy-request split: quality requirement 'must stay frontier' disallows routing to smaller tiers.";
  } else if (primaryModel.tier === "smallest") {
    l2Reason =
      "0% easy-request split: primary model is already in the smallest tier.";
  } else {
    const policy = EASY_REQUEST_SPLIT_BY_TASK[line.taskType];
    const easyTarget = pickCheapestModelInTiers(line, catalog, ["smallest"]);
    const primaryUnitCost = computeRawMonthlyCost(
      1,
      line.avgInputTokens,
      line.avgOutputTokens,
      primaryModel,
    );
    const easyUnitCost = easyTarget
      ? computeRawMonthlyCost(
          1,
          line.avgInputTokens,
          line.avgOutputTokens,
          easyTarget,
        )
      : Infinity;

    if (easyTarget && easyUnitCost < primaryUnitCost) {
      routedEasyModel = easyTarget;
      routedEasySharePct = policy.splitPct;
      const easyShare = routedEasySharePct / 100;
      l2Slices = [
        createTrafficSlice(
          line.requestsPerMonth * (1 - easyShare),
          line.avgInputTokens,
          line.avgOutputTokens,
          primaryModel,
        ),
        createTrafficSlice(
          line.requestsPerMonth * easyShare,
          line.avgInputTokens,
          line.avgOutputTokens,
          easyTarget,
        ),
      ];
      l2Reason = `${policy.reason} Target: ${easyTarget.displayName}.`;
    } else {
      l2Reason =
        "0% easy-request split: no cheaper smallest-tier routing target found in catalog.";
    }
  }
  const costAfterL2 = sumSlicesCost(l2Slices);

  // Lever 3: Prompt caching on the RESULTING slices only (never the replaced model).
  const l3Slices = l2Slices.map((slice) =>
    applyCachingToSlice(slice, line.repeatedPrefixPct),
  );
  const costAfterL3 = sumSlicesCost(l3Slices);
  const anyCached = l3Slices.some((slice) => slice.cachingApplied);
  const l3Reason = anyCached
    ? `Applied prompt caching at ${line.repeatedPrefixPct}% repeated prefix on resulting model(s), including first-use cache writes.`
    : line.repeatedPrefixPct <= 0
      ? "No caching savings: repeated prefix is 0%."
      : `No caching savings: resulting model ${primaryModel.displayName} has no cheaper documented cache read rate.`;

  // Lever 4: Batch discount on wait-tolerant traffic share, respecting per-provider stacking.
  const l4Slices = l3Slices.map((slice) =>
    applyBatchToSlice(
      slice,
      line.waitTolerant24hPct,
      line.repeatedPrefixPct,
      resolveBatchCacheStack(slice.model.provider, options),
    ),
  );
  const costAfterL4 = sumSlicesCost(l4Slices);
  const l4Saving = Math.max(0, costAfterL3 - costAfterL4);
  const l4Reason =
    l4Saving > 0
      ? `Applied batch discount to the ${line.waitTolerant24hPct}% wait-tolerant share on remaining post-cache cost.`
      : line.waitTolerant24hPct <= 0
        ? "No batch savings: 0% of requests can wait 24h."
        : "No batch savings: resulting model(s) have no documented batch discount or caching already exceeds batch discount.";

  // Lever 5: Flat 20% committed capacity discount on post-lever total.
  const costAfterL5 = applyCommittedCapacityDiscount(
    costAfterL4,
    options.applyCommittedCapacity,
  );
  const l5Reason = options.applyCommittedCapacity
    ? "Applied assumed flat 20% committed-capacity discount on the post-lever total."
    : "Committed-capacity discount disabled.";

  const levers: LeverBreakdown[] = [
    {
      lever: "downgrade",
      label: LEVER_LABELS.downgrade,
      costBeforeUsd: costBeforeL1,
      costAfterUsd: costAfterL1,
      savingsUsd: Math.max(0, costBeforeL1 - costAfterL1),
      reason: l1Reason,
    },
    {
      lever: "routing",
      label: LEVER_LABELS.routing,
      costBeforeUsd: costAfterL1,
      costAfterUsd: costAfterL2,
      savingsUsd: Math.max(0, costAfterL1 - costAfterL2),
      reason: l2Reason,
      assumedSplitPct: routedEasySharePct,
    },
    {
      lever: "caching",
      label: LEVER_LABELS.caching,
      costBeforeUsd: costAfterL2,
      costAfterUsd: costAfterL3,
      savingsUsd: Math.max(0, costAfterL2 - costAfterL3),
      reason: l3Reason,
    },
    {
      lever: "batch",
      label: LEVER_LABELS.batch,
      costBeforeUsd: costAfterL3,
      costAfterUsd: costAfterL4,
      savingsUsd: Math.max(0, costAfterL3 - costAfterL4),
      reason: l4Reason,
    },
    {
      lever: "committed_capacity",
      label: LEVER_LABELS.committed_capacity,
      costBeforeUsd: costAfterL4,
      costAfterUsd: costAfterL5,
      savingsUsd: Math.max(0, costAfterL4 - costAfterL5),
      reason: l5Reason,
    },
  ];

  const monthlySavingsUsd = Math.max(0, costBeforeL1 - costAfterL5);

  return {
    lineId: line.id,
    label: line.label,
    originalModelId: originalModel.modelId,
    originalProvider: originalModel.provider,
    resultingModelId: primaryModel.modelId,
    resultingProvider: primaryModel.provider,
    routedEasyModelId: routedEasyModel?.modelId,
    routedEasySharePct,
    currentMonthlyUsd: costBeforeL1,
    optimizedMonthlyUsd: costAfterL5,
    monthlySavingsUsd,
    oneSentenceReason: buildOneSentenceReason(
      line,
      originalModel,
      primaryModel,
      levers,
      monthlySavingsUsd,
    ),
    levers,
    topModelOptions: buildTopModelOptions(
      line,
      catalog,
      allowedTiers,
      primaryModel.modelId,
    ),
  };
}

/**
 * Evaluates each lever independently against the baseline model to demonstrate
 * what naive standalone summation would report before sequential anti-double-counting.
 */
export function computeStandaloneLeverSavings(
  rawLine: WorkloadLine,
  catalog: readonly ModelPricing[],
  rawOptions?: Partial<EngineOptions>,
): Readonly<Record<LeverId, number>> {
  const line = WorkloadInputSchema.shape.lines.element.parse(rawLine);
  const options = EngineOptionsSchema.parse(rawOptions ?? {});

  const originalModel = findModelOrThrow(catalog, line.provider, line.modelId);
  const baseSlice = createTrafficSlice(
    line.requestsPerMonth,
    line.avgInputTokens,
    line.avgOutputTokens,
    originalModel,
  );
  const baseCost = baseSlice.totalCostUsd;

  const allowedTiers = ALLOWED_TIERS_BY_QUALITY[line.qualityRequirement];
  const cheapestAllowed = pickCheapestModelInTiers(line, catalog, allowedTiers);
  const downgradeSaving = cheapestAllowed
    ? Math.max(
        0,
        baseCost -
          computeRawMonthlyCost(
            line.requestsPerMonth,
            line.avgInputTokens,
            line.avgOutputTokens,
            cheapestAllowed,
          ),
      )
    : 0;

  let routingSaving = 0;
  if (
    line.qualityRequirement !== "must stay frontier" &&
    originalModel.tier !== "smallest"
  ) {
    const easyTarget = pickCheapestModelInTiers(line, catalog, ["smallest"]);
    if (easyTarget) {
      const easyShare = EASY_REQUEST_SPLIT_BY_TASK[line.taskType].splitPct / 100;
      const routedCost =
        baseCost * (1 - easyShare) +
        computeRawMonthlyCost(
          line.requestsPerMonth * easyShare,
          line.avgInputTokens,
          line.avgOutputTokens,
          easyTarget,
        );
      routingSaving = Math.max(0, baseCost - routedCost);
    }
  }

  const cachingSaving = Math.max(
    0,
    baseCost - applyCachingToSlice(baseSlice, line.repeatedPrefixPct).totalCostUsd,
  );

  const batchSaving = Math.max(
    0,
    baseCost -
      applyBatchToSlice(
        baseSlice,
        line.waitTolerant24hPct,
        line.repeatedPrefixPct,
        resolveBatchCacheStack(originalModel.provider, options),
      ).totalCostUsd,
  );

  const committedSaving = Math.max(
    0,
    baseCost -
      applyCommittedCapacityDiscount(baseCost, options.applyCommittedCapacity),
  );

  return {
    downgrade: downgradeSaving,
    routing: routingSaving,
    caching: cachingSaving,
    batch: batchSaving,
    committed_capacity: committedSaving,
  };
}

function classifyRecommendationTier(
  totalMonthlySavingsUsd: number,
): RecommendationTier {
  if (totalMonthlySavingsUsd > HIGH_SAVINGS_THRESHOLD_USD) {
    return "high_savings";
  }
  if (totalMonthlySavingsUsd < LOW_SAVINGS_THRESHOLD_USD) {
    return "already_efficient";
  }
  return "moderate_savings";
}

function buildHonestAssessment(
  tier: RecommendationTier,
  totalMonthlySavingsUsd: number,
): string {
  if (tier === "already_efficient") {
    return `Your workload is already cost-efficient (estimated savings of $${totalMonthlySavingsUsd.toFixed(2)}/mo are under $50/mo). We won't invent savings — sign up if you'd like an alert when model prices drop.`;
  }
  if (tier === "high_savings") {
    return `Strong optimization opportunity: estimated savings of $${totalMonthlySavingsUsd.toFixed(2)}/mo ($${(totalMonthlySavingsUsd * 12).toFixed(2)}/yr) exceed $1,000/mo.`;
  }
  return `Estimated savings of $${totalMonthlySavingsUsd.toFixed(2)}/mo ($${(totalMonthlySavingsUsd * 12).toFixed(2)}/yr) without compromising your quality tier.`;
}

/** Optimizes a multi-line LLM workload deterministically without I/O or randomness. */
export function optimizeWorkload(
  rawInput: WorkloadInput,
  catalog: readonly ModelPricing[],
  rawOptions?: Partial<EngineOptions>,
): WorkloadOptimizationResult {
  const input = WorkloadInputSchema.parse(rawInput);
  const options = EngineOptionsSchema.parse(rawOptions ?? {});

  const lineResults = input.lines.map((line) =>
    optimizeLine(line, catalog, options),
  );

  const totalCurrentMonthlyUsd = lineResults.reduce(
    (sum, line) => sum + line.currentMonthlyUsd,
    0,
  );
  const totalOptimizedMonthlyUsd = lineResults.reduce(
    (sum, line) => sum + line.optimizedMonthlyUsd,
    0,
  );
  const totalMonthlySavingsUsd = Math.max(
    0,
    totalCurrentMonthlyUsd - totalOptimizedMonthlyUsd,
  );
  const totalAnnualSavingsUsd = totalMonthlySavingsUsd * 12;
  const savingsPct =
    totalCurrentMonthlyUsd > 0
      ? Math.min(100, (totalMonthlySavingsUsd / totalCurrentMonthlyUsd) * 100)
      : 0;

  const leverIds: readonly LeverId[] = [
    "downgrade",
    "routing",
    "caching",
    "batch",
    "committed_capacity",
  ];
  const leverTotals = leverIds.map((leverId) => ({
    lever: leverId,
    label: LEVER_LABELS[leverId],
    savingsUsd: lineResults.reduce((sum, line) => {
      const found = line.levers.find((l) => l.lever === leverId);
      return sum + (found?.savingsUsd ?? 0);
    }, 0),
  }));

  const recommendationTier = classifyRecommendationTier(totalMonthlySavingsUsd);

  return {
    totalCurrentMonthlyUsd,
    totalOptimizedMonthlyUsd,
    totalMonthlySavingsUsd,
    totalAnnualSavingsUsd,
    savingsPct,
    recommendationTier,
    honestAssessment: buildHonestAssessment(
      recommendationTier,
      totalMonthlySavingsUsd,
    ),
    committedCapacityAssumed: options.applyCommittedCapacity,
    leverTotals,
    lines: lineResults,
  };
}
