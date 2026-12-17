import type {
  DepartureSlot,
  HazardEvent,
  PlanTripResponse,
  SafetyTier,
  SafetyToggles,
} from './schemas.js';

export function classifySafetyTier(score: number): SafetyTier {
  if (score >= 80) return 'good';
  if (score >= 55) return 'moderate';
  if (score >= 30) return 'poor';
  return 'severe';
}

/**
 * Computes effective penalty for a single hazard given the user's active safety toggles.
 */
export function computeEffectiveHazardPenalty(hazard: HazardEvent, toggles: SafetyToggles): number {
  if (hazard.isMinorDisruption && !toggles.includeMinorDisruptions) {
    return 0;
  }

  let penalty = hazard.basePenalty;

  if (hazard.isDarkHazard && toggles.avoidDark) {
    penalty = Math.round(penalty * 1.85);
  }

  if (hazard.isIceSnowHazard && toggles.strictIceSnow) {
    penalty = Math.round(penalty * 1.45);
  }

  return Math.min(100, Math.max(0, penalty));
}

/**
 * Aggregates hazards into a 0–100 safety score (100 = safest).
 * Combines worst single hazard (60% weight) with cumulative exposure (40% weight)
 * so a localized black-ice stretch is never masked by otherwise clear roads.
 */
export function scoreHazards(hazards: HazardEvent[], toggles: SafetyToggles): number {
  const penalties = hazards
    .map((hazard) => computeEffectiveHazardPenalty(hazard, toggles))
    .filter((value) => value > 0);

  if (penalties.length === 0) {
    return 100;
  }

  const maxPenalty = Math.max(...penalties);
  const additionalPenalty = penalties.reduce((sum, value) => sum + value, 0) - maxPenalty;
  const combinedPenalty = Math.min(100, Math.round(maxPenalty * 0.72 + additionalPenalty * 0.35));

  return Math.max(0, Math.min(100, 100 - combinedPenalty));
}

/**
 * Selects the safest departure slot index.
 * Ties within 2 points favor the earlier convenient departure.
 */
export function pickRecommendedSlotIndex(slots: DepartureSlot[]): number {
  if (slots.length === 0) {
    return -1;
  }

  let bestIndex = 0;
  let bestScore = slots[0]?.score ?? -1;

  for (let i = 1; i < slots.length; i++) {
    const slot = slots[i];
    if (!slot) continue;
    if (slot.score > bestScore + 2) {
      bestScore = slot.score;
      bestIndex = i;
    }
  }

  return bestIndex;
}

/**
 * Re-scores an already-fetched trip plan instantaneously on the client when the user
 * flips safety preference toggles (zero redundant backend API calls).
 */
export function rescorePlanWithToggles(
  plan: PlanTripResponse,
  toggles: SafetyToggles,
): PlanTripResponse {
  const slots = plan.slots.map((slot) => {
    const visibleHazards = slot.hazards.filter(
      (hazard) => !hazard.isMinorDisruption || toggles.includeMinorDisruptions,
    );
    const score = scoreHazards(slot.hazards, toggles);
    const tier = classifySafetyTier(score);

    const segments = slot.segments.map((segment) => {
      const overlappingHazards = visibleHazards.filter(
        (hazard) => hazard.toKm >= segment.fromKm && hazard.fromKm <= segment.toKm,
      );
      const segScore = scoreHazards(overlappingHazards, toggles);
      return {
        ...segment,
        score: segScore,
        tier: classifySafetyTier(segScore),
      };
    });

    return {
      ...slot,
      score,
      tier,
      segments,
    };
  });

  return {
    ...plan,
    slots,
    recommendedSlotIndex: pickRecommendedSlotIndex(slots),
  };
}
