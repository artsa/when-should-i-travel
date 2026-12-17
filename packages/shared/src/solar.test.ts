import { describe, expect, it } from 'vitest';
import { classifyLightCondition, evaluateLighting, getSolarElevationDegrees } from './solar.js';

describe('solar lighting calculation', () => {
  it('classifies elevation bands with nautical dusk at -12°', () => {
    expect(classifyLightCondition(5)).toBe('daylight');
    expect(classifyLightCondition(0.1)).toBe('daylight');
    expect(classifyLightCondition(0)).toBe('civil_twilight');
    expect(classifyLightCondition(-5.9)).toBe('civil_twilight');
    expect(classifyLightCondition(-6)).toBe('nautical_twilight');
    expect(classifyLightCondition(-11.9)).toBe('nautical_twilight');
    expect(classifyLightCondition(-12)).toBe('dark');
    expect(classifyLightCondition(-25)).toBe('dark');
  });

  it('computes Helsinki winter midday as daylight and winter evening as dark', () => {
    // Dec 21 in Helsinki (60.1699°N, 24.9384°E): solar noon ~10:18 UTC (~6.5° elevation)
    const midday = evaluateLighting(60.1699, 24.9384, new Date('2026-12-21T10:18:00Z'));
    expect(midday.condition).toBe('daylight');
    expect(midday.elevationDeg).toBeGreaterThan(4);
    expect(midday.elevationDeg).toBeLessThan(10);

    // Dec 21 17:00 UTC (19:00 EET) in Helsinki is well past nautical dusk
    const evening = evaluateLighting(60.1699, 24.9384, new Date('2026-12-21T17:00:00Z'));
    expect(evening.condition).toBe('dark');
    expect(evening.elevationDeg).toBeLessThan(-12);
  });

  it('handles Lapland summer midnight sun and winter polar night', () => {
    // Rovaniemi (66.5039°N, 25.7294°E) summer solstice midnight (22:00 UTC = 01:00 EEST)
    const midnightSun = getSolarElevationDegrees(
      66.5039,
      25.7294,
      new Date('2026-06-21T22:00:00Z'),
    );
    expect(midnightSun).toBeGreaterThan(-1);

    // Rovaniemi winter solstice midday (10:15 UTC = 12:15 EET) stays near or below horizon
    const polarMidday = getSolarElevationDegrees(
      66.5039,
      25.7294,
      new Date('2026-12-21T10:15:00Z'),
    );
    expect(polarMidday).toBeLessThan(1);
  });
});
