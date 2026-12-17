import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SAFETY_TOGGLES,
  type DepartureSlot,
  type HazardEvent,
  type PlanTripResponse,
} from './schemas.js';
import {
  classifySafetyTier,
  pickRecommendedSlotIndex,
  rescorePlanWithToggles,
  scoreHazards,
} from './scoring.js';

function makeHazard(overrides: Partial<HazardEvent>): HazardEvent {
  return {
    id: 'h1',
    category: 'road',
    severity: 'high',
    code: 'SLIPPERY',
    titleEn: 'Slippery road',
    titleFi: 'Liukas tie',
    detailEn: 'Icy patches',
    detailFi: 'Jäisiä kohtia',
    startTime: '2026-12-17T08:00:00Z',
    endTime: '2026-12-17T08:45:00Z',
    offsetStartMinutes: 30,
    offsetEndMinutes: 75,
    fromKm: 40,
    toKm: 110,
    locationLabel: 'VT 3 Hämeenlinna',
    source: 'digitraffic',
    basePenalty: 35,
    coordinates: { lat: 61.0, lon: 24.46 },
    cameras: [],
    ...overrides,
  };
}

describe('safety scoring engine', () => {
  it('amplifies dark and ice/snow hazards when user toggles are enabled', () => {
    const darkHazard = makeHazard({
      id: 'dark',
      category: 'lighting',
      isDarkHazard: true,
      basePenalty: 18,
    });
    const iceHazard = makeHazard({
      id: 'ice',
      category: 'road',
      isIceSnowHazard: true,
      basePenalty: 30,
    });

    const defaultScore = scoreHazards([darkHazard, iceHazard], DEFAULT_SAFETY_TOGGLES);
    const strictScore = scoreHazards([darkHazard, iceHazard], {
      avoidDark: true,
      strictIceSnow: true,
      includeMinorDisruptions: true,
    });

    expect(strictScore).toBeLessThan(defaultScore);
  });

  it('ignores minor disruptions when includeMinorDisruptions is false', () => {
    const roadwork = makeHazard({
      id: 'rw',
      category: 'traffic',
      isMinorDisruption: true,
      basePenalty: 15,
    });

    expect(
      scoreHazards([roadwork], { ...DEFAULT_SAFETY_TOGGLES, includeMinorDisruptions: false }),
    ).toBe(100);
    expect(
      scoreHazards([roadwork], { ...DEFAULT_SAFETY_TOGGLES, includeMinorDisruptions: true }),
    ).toBeLessThan(100);
  });

  it('favors earlier departure on close ties within 2 points', () => {
    const baseSlot: DepartureSlot = {
      departureTime: '2026-12-17T07:00:00Z',
      arrivalTime: '2026-12-17T09:00:00Z',
      score: 88,
      tier: classifySafetyTier(88),
      dominantLight: 'daylight',
      darkMinutes: 0,
      twilightMinutes: 15,
      daylightMinutes: 105,
      estimatedDelayMinutes: 0,
      roadForecastAvailable: true,
      hazards: [],
      segments: [],
    };

    const slots: DepartureSlot[] = [
      baseSlot,
      { ...baseSlot, departureTime: '2026-12-17T07:30:00Z', score: 90 }, // within 2 pts -> keep earlier
      { ...baseSlot, departureTime: '2026-12-17T08:00:00Z', score: 95 }, // >2 pts better -> pick this
    ];

    expect(pickRecommendedSlotIndex(slots)).toBe(2);
  });

  it('rescores plan slots on the client when toggling avoidDark', () => {
    const plan: PlanTripResponse = {
      apiVersion: 'v1',
      generatedAt: '2026-12-17T06:00:00Z',
      origin: { label: 'Helsinki', lat: 60.17, lon: 24.94 },
      destination: { label: 'Tampere', lat: 61.5, lon: 23.79 },
      route: {
        distanceMeters: 178_000,
        durationSeconds: 7200,
        summary: 'VT 3',
        isMainRoadSubstitute: false,
        coordinates: [
          [24.94, 60.17],
          [23.79, 61.5],
        ],
      },
      roadDataCoverage: {
        coveragePct: 100,
        coveredWaypoints: 5,
        totalWaypoints: 5,
        incomplete: false,
        canOfferMainRoadSubstitute: false,
      },
      horizonHours: 12,
      earliestStartTime: '07:00',
      latestArrivalTime: '23:00',
      prunedSlotCount: 4,
      recommendedSlotIndex: 0,
      notices: [],
      slots: [
        {
          departureTime: '2026-12-17T16:00:00Z',
          arrivalTime: '2026-12-17T18:00:00Z',
          score: 85,
          tier: 'good',
          dominantLight: 'dark',
          darkMinutes: 120,
          twilightMinutes: 0,
          daylightMinutes: 0,
          estimatedDelayMinutes: 0,
          roadForecastAvailable: true,
          hazards: [
            makeHazard({ id: 'dark1', category: 'lighting', isDarkHazard: true, basePenalty: 20 }),
          ],
          segments: [],
        },
        {
          departureTime: '2026-12-17T09:00:00Z',
          arrivalTime: '2026-12-17T11:00:00Z',
          score: 84,
          tier: 'good',
          dominantLight: 'daylight',
          darkMinutes: 0,
          twilightMinutes: 0,
          daylightMinutes: 120,
          estimatedDelayMinutes: 0,
          roadForecastAvailable: true,
          hazards: [makeHazard({ id: 'wind1', category: 'weather', basePenalty: 22 })],
          segments: [],
        },
      ],
    };

    const rescored = rescorePlanWithToggles(plan, {
      avoidDark: true,
      strictIceSnow: false,
      includeMinorDisruptions: true,
    });

    expect(rescored.recommendedSlotIndex).toBe(1);
    expect(rescored.slots[0]?.score).toBeLessThan(rescored.slots[1]?.score ?? 0);
  });
});
