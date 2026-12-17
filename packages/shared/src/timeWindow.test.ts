import { describe, expect, it } from 'vitest';
import {
  alignToNextHalfHour,
  generateCandidateDepartureSlots,
  getLocalMinutesOfDay,
} from './timeWindow.js';

describe('bounded departure slot generation', () => {
  it('aligns timestamps up to the next 30-minute boundary', () => {
    expect(alignToNextHalfHour(new Date('2026-12-17T06:12:00Z')).toISOString()).toBe(
      '2026-12-17T06:30:00.000Z',
    );
    expect(alignToNextHalfHour(new Date('2026-12-17T06:30:00Z')).toISOString()).toBe(
      '2026-12-17T06:30:00.000Z',
    );
  });

  it('prunes slots earlier than 07:00 or arriving after 23:00 in Europe/Helsinki', () => {
    // 02:00 UTC in December = 04:00 EET (Europe/Helsinki)
    const now = new Date('2026-12-17T02:00:00Z');
    const result = generateCandidateDepartureSlots({
      now,
      durationSeconds: 2 * 3600, // 2-hour drive
      horizonHours: 24,
      earliestStartTime: '07:00',
      latestArrivalTime: '23:00',
    });

    expect(result.totalGenerated).toBe(49);
    expect(result.prunedCount).toBeGreaterThan(0);
    expect(result.candidates.length).toBeGreaterThan(0);

    for (const slot of result.candidates) {
      const depMin = getLocalMinutesOfDay(slot.departure, 'Europe/Helsinki');
      const arrMin = getLocalMinutesOfDay(slot.arrival, 'Europe/Helsinki');
      expect(depMin).toBeGreaterThanOrEqual(7 * 60);
      expect(arrMin).toBeLessThanOrEqual(23 * 60);
      expect(arrMin).toBeGreaterThan(depMin);
    }
  });

  it('returns zero candidates when route duration cannot fit inside bounds', () => {
    const result = generateCandidateDepartureSlots({
      now: new Date('2026-12-17T05:00:00Z'),
      durationSeconds: 5 * 3600,
      horizonHours: 12,
      earliestStartTime: '09:00',
      latestArrivalTime: '12:00',
    });

    expect(result.candidates).toHaveLength(0);
    expect(result.prunedCount).toBe(result.totalGenerated);
  });
});
