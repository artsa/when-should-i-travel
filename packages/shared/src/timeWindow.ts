import type { HorizonHours, TimeOfDay } from './schemas.js';

const FINLAND_TIME_ZONE = 'Europe/Helsinki';
const SLOT_STEP_MINUTES = 30;

export interface CandidateDepartureWindow {
  departure: Date;
  arrival: Date;
}

export interface SlotGenerationResult {
  candidates: CandidateDepartureWindow[];
  totalGenerated: number;
  prunedCount: number;
}

function parseTimeOfDayMinutes(value: TimeOfDay): number {
  const [hoursStr, minutesStr] = value.split(':');
  return Number(hoursStr) * 60 + Number(minutesStr);
}

/**
 * Returns local wall-clock minutes since midnight (0..1439) in the target IANA timezone.
 */
export function getLocalMinutesOfDay(date: Date, timeZone = FINLAND_TIME_ZONE): number {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  return hour * 60 + minute;
}

/**
 * Rounds `now` up to the next clean 30-minute boundary (or keeps exact boundary).
 */
export function alignToNextHalfHour(now: Date): Date {
  const stepMs = SLOT_STEP_MINUTES * 60_000;
  const ms = now.getTime();
  const remainder = ms % stepMs;
  if (remainder === 0) {
    return new Date(ms);
  }
  return new Date(ms + (stepMs - remainder));
}

/**
 * Checks whether a departure/arrival pair respects the user's daily time bounds
 * (e.g. earliest departure 07:00, latest arrival 23:00 in Europe/Helsinki).
 */
export function isWithinTimeBounds(
  departure: Date,
  arrival: Date,
  earliestStartTime: TimeOfDay | null | undefined,
  latestArrivalTime: TimeOfDay | null | undefined,
  timeZone = FINLAND_TIME_ZONE,
): boolean {
  const depMin = getLocalMinutesOfDay(departure, timeZone);
  const arrMin = getLocalMinutesOfDay(arrival, timeZone);

  if (earliestStartTime) {
    const earliestMin = parseTimeOfDayMinutes(earliestStartTime);
    if (depMin < earliestMin) {
      return false;
    }
  }

  if (latestArrivalTime) {
    const latestMin = parseTimeOfDayMinutes(latestArrivalTime);
    // Reject trips that cross midnight past latestArrivalTime (arrMin < depMin)
    // as well as trips arriving after latestArrivalTime on the same day.
    const crossesMidnight =
      arrival.getTime() - departure.getTime() >= 86_400_000 || arrMin < depMin;
    if (crossesMidnight || arrMin > latestMin) {
      return false;
    }
  }

  return true;
}

/**
 * Generates 30-minute departure candidates across the 12h or 24h planning horizon,
 * pruning slots outside the user's earliest start and latest arrival bounds.
 */
export function generateCandidateDepartureSlots(options: {
  now: Date;
  durationSeconds: number;
  horizonHours: HorizonHours;
  earliestStartTime?: TimeOfDay | null | undefined;
  latestArrivalTime?: TimeOfDay | null | undefined;
  timeZone?: string;
}): SlotGenerationResult {
  const {
    now,
    durationSeconds,
    horizonHours,
    earliestStartTime,
    latestArrivalTime,
    timeZone = FINLAND_TIME_ZONE,
  } = options;

  const start = alignToNextHalfHour(now);
  const totalSteps = Math.floor((horizonHours * 60) / SLOT_STEP_MINUTES) + 1;
  const durationMs = Math.max(60_000, Math.round(durationSeconds * 1000));

  const candidates: CandidateDepartureWindow[] = [];
  for (let step = 0; step < totalSteps; step++) {
    const departure = new Date(start.getTime() + step * SLOT_STEP_MINUTES * 60_000);
    const arrival = new Date(departure.getTime() + durationMs);

    if (isWithinTimeBounds(departure, arrival, earliestStartTime, latestArrivalTime, timeZone)) {
      candidates.push({ departure, arrival });
    }
  }

  return {
    candidates,
    totalGenerated: totalSteps,
    prunedCount: totalSteps - candidates.length,
  };
}
