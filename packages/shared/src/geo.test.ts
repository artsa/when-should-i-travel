import { describe, expect, it } from 'vitest';
import { haversineKm, sampleRouteWaypoints } from './geo.js';

describe('geospatial utilities', () => {
  it('computes Helsinki to Tampere straight-line distance accurately (~161 km)', () => {
    const km = haversineKm({ lat: 60.1699, lon: 24.9384 }, { lat: 61.4978, lon: 23.761 });
    expect(km).toBeGreaterThan(155);
    expect(km).toBeLessThan(166);
  });

  it('samples route polyline into 5..25 ordered waypoints with cumulative distance & duration', () => {
    const coords: [number, number][] = [
      [24.9384, 60.1699],
      [24.4643, 60.9959],
      [23.761, 61.4978],
    ];
    const waypoints = sampleRouteWaypoints(coords, 7200, 12);

    expect(waypoints.length).toBeGreaterThanOrEqual(5);
    expect(waypoints.length).toBeLessThanOrEqual(25);
    expect(waypoints[0]?.cumulativeKm).toBe(0);
    expect(waypoints[waypoints.length - 1]?.cumulativeSeconds).toBe(7200);
  });
});
