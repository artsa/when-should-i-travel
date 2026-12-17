import { DEFAULT_SAFETY_TOGGLES } from '@when-should-i-travel/shared';
import { describe, expect, it } from 'vitest';
import {
  MockGeocodingProvider,
  MockRoadConditionProvider,
  MockRoutingProvider,
  MockWeatherProvider,
} from '../providers/mock.js';
import type { ProviderBundle } from '../providers/types.js';
import { executePlanTrip } from './planTrip.js';

const mockProviders: ProviderBundle = {
  routing: new MockRoutingProvider(),
  geocoding: new MockGeocodingProvider(),
  weather: new MockWeatherProvider(),
  road: new MockRoadConditionProvider(),
};

describe('executePlanTrip', () => {
  it('prunes slots outside earliestStartTime and latestArrivalTime and picks safest window', async () => {
    const plan = await executePlanTrip(
      {
        origin: { label: 'Helsinki', lat: 60.1699, lon: 24.9384 },
        destination: { label: 'Tampere', lat: 61.4978, lon: 23.761 },
        horizonHours: 24,
        earliestStartTime: '07:00',
        latestArrivalTime: '23:00',
        toggles: DEFAULT_SAFETY_TOGGLES,
        language: 'fi',
        preferMainRoads: false,
      },
      mockProviders,
      new Date('2026-12-17T02:00:00Z'), // 04:00 EET
    );

    expect(plan.apiVersion).toBe('v1');
    expect(plan.prunedSlotCount).toBeGreaterThan(0);
    expect(plan.slots.length).toBeGreaterThan(0);
    expect(plan.recommendedSlotIndex).toBeGreaterThanOrEqual(0);
    expect(plan.roadDataCoverage.incomplete).toBe(false);
  });

  it('notifies when smaller roads lack road-condition data and improves coverage on main-road substitute', async () => {
    const baseReq = {
      origin: { label: 'Helsinki', lat: 60.1699, lon: 24.9384 },
      destination: { label: 'Sysmä, Pikkutie 14', lat: 61.503, lon: 25.685 },
      horizonHours: 12 as const,
      earliestStartTime: '07:00',
      latestArrivalTime: '23:00',
      toggles: DEFAULT_SAFETY_TOGGLES,
      language: 'fi' as const,
    };

    const primaryPlan = await executePlanTrip(
      { ...baseReq, preferMainRoads: false },
      mockProviders,
      new Date('2026-12-17T06:00:00Z'),
    );
    expect(primaryPlan.roadDataCoverage.incomplete).toBe(true);
    expect(primaryPlan.roadDataCoverage.canOfferMainRoadSubstitute).toBe(true);
    expect(primaryPlan.notices.some((n) => n.code === 'SMALL_ROAD_DATA_INCOMPLETE')).toBe(true);

    const substitutePlan = await executePlanTrip(
      { ...baseReq, preferMainRoads: true },
      mockProviders,
      new Date('2026-12-17T06:00:00Z'),
    );
    expect(substitutePlan.route.isMainRoadSubstitute).toBe(true);
    expect(substitutePlan.roadDataCoverage.coveragePct).toBeGreaterThan(
      primaryPlan.roadDataCoverage.coveragePct,
    );
    expect(substitutePlan.roadDataCoverage.incomplete).toBe(false);
  });
});
