import type { LatLon } from './schemas.js';

const EARTH_RADIUS_KM = 6371;
const DEG_TO_RAD = Math.PI / 180;

export function haversineKm(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * DEG_TO_RAD;
  const dLon = (b.lon - a.lon) * DEG_TO_RAD;
  const lat1 = a.lat * DEG_TO_RAD;
  const lat2 = b.lat * DEG_TO_RAD;

  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface SampledWaypoint {
  index: number;
  lat: number;
  lon: number;
  cumulativeKm: number;
  cumulativeSeconds: number;
  segmentCoordinates: [number, number][];
}

/**
 * Resamples a GeoJSON [lon, lat][] route line into 5..25 evenly distributed waypoints
 * (approx every ~12 km) for fast weather, road condition, and solar lighting checks.
 */
export function sampleRouteWaypoints(
  coordinates: [number, number][],
  totalDurationSeconds: number,
  targetSpacingKm = 12,
): SampledWaypoint[] {
  if (coordinates.length === 0) {
    return [];
  }

  const first = coordinates[0];
  if (!first) {
    return [];
  }
  if (coordinates.length === 1) {
    return [
      {
        index: 0,
        lat: first[1],
        lon: first[0],
        cumulativeKm: 0,
        cumulativeSeconds: 0,
        segmentCoordinates: [first],
      },
    ];
  }

  const cumulativeDistances: number[] = [0];
  for (let i = 1; i < coordinates.length; i++) {
    const prev = coordinates[i - 1];
    const curr = coordinates[i];
    if (!prev || !curr) continue;
    const dist = haversineKm({ lat: prev[1], lon: prev[0] }, { lat: curr[1], lon: curr[0] });
    cumulativeDistances.push((cumulativeDistances[i - 1] ?? 0) + dist);
  }

  const totalKm = cumulativeDistances[cumulativeDistances.length - 1] ?? 0;
  const desiredCount = Math.max(5, Math.min(25, Math.round(totalKm / targetSpacingKm) + 1));
  const stepKm = totalKm > 0 ? totalKm / (desiredCount - 1) : 0;

  const waypoints: SampledWaypoint[] = [];
  let coordCursor = 0;

  for (let sampleIdx = 0; sampleIdx < desiredCount; sampleIdx++) {
    const targetKm = sampleIdx === desiredCount - 1 ? totalKm : sampleIdx * stepKm;
    const startCursor = coordCursor;

    while (
      coordCursor < cumulativeDistances.length - 2 &&
      (cumulativeDistances[coordCursor + 1] ?? 0) < targetKm
    ) {
      coordCursor++;
    }

    const p1 = coordinates[coordCursor] ?? first;
    const p2 = coordinates[Math.min(coordCursor + 1, coordinates.length - 1)] ?? p1;
    const d1 = cumulativeDistances[coordCursor] ?? 0;
    const d2 = cumulativeDistances[Math.min(coordCursor + 1, cumulativeDistances.length - 1)] ?? d1;
    const ratio = d2 > d1 ? Math.max(0, Math.min(1, (targetKm - d1) / (d2 - d1))) : 0;

    const lon = p1[0] + (p2[0] - p1[0]) * ratio;
    const lat = p1[1] + (p2[1] - p1[1]) * ratio;
    const progress = totalKm > 0 ? targetKm / totalKm : sampleIdx / Math.max(1, desiredCount - 1);

    const sliceEnd = Math.min(coordinates.length, coordCursor + 2);
    const segmentCoordinates = coordinates.slice(startCursor, Math.max(startCursor + 2, sliceEnd));

    waypoints.push({
      index: sampleIdx,
      lat,
      lon,
      cumulativeKm: Math.round(targetKm * 10) / 10,
      cumulativeSeconds: Math.round(progress * totalDurationSeconds),
      segmentCoordinates: segmentCoordinates.length >= 2 ? segmentCoordinates : [p1, p2],
    });
  }

  return waypoints;
}
