import type { LightCondition } from './schemas.js';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

/**
 * Computes solar elevation angle in degrees using NOAA solar position equations.
 * Accurate to <0.05 degrees across Finnish latitudes (59°N–70°N), including
 * Arctic winter polar night and summer midnight sun without external API calls.
 */
export function getSolarElevationDegrees(lat: number, lon: number, date: Date): number {
  const julianDay = date.getTime() / 86_400_000 + 2_440_587.5;
  const julianCentury = (julianDay - 2_451_545.0) / 36_525;

  const geomMeanLongSunDeg =
    (280.46646 + julianCentury * (36_000.76983 + julianCentury * 0.0003032)) % 360;
  const geomMeanAnomSunDeg = 357.52911 + julianCentury * (35_999.05029 - 0.0001537 * julianCentury);
  const eccentEarthOrbit =
    0.016708634 - julianCentury * (0.000042037 + 0.0000001267 * julianCentury);

  const anomRad = geomMeanAnomSunDeg * DEG_TO_RAD;
  const sunEqOfCtr =
    Math.sin(anomRad) * (1.914602 - julianCentury * (0.004817 + 0.000014 * julianCentury)) +
    Math.sin(2 * anomRad) * (0.019993 - 0.000101 * julianCentury) +
    Math.sin(3 * anomRad) * 0.000289;

  const sunTrueLongDeg = geomMeanLongSunDeg + sunEqOfCtr;
  const omega = 125.04 - 1934.136 * julianCentury;
  const sunAppLongDeg = sunTrueLongDeg - 0.00569 - 0.00478 * Math.sin(omega * DEG_TO_RAD);

  const meanObliqEclipticDeg =
    23 +
    (26 +
      (21.448 - julianCentury * (46.815 + julianCentury * (0.00059 - julianCentury * 0.001813))) /
        60) /
      60;
  const obliqCorrDeg = meanObliqEclipticDeg + 0.00256 * Math.cos(omega * DEG_TO_RAD);

  const sinDecl = Math.sin(obliqCorrDeg * DEG_TO_RAD) * Math.sin(sunAppLongDeg * DEG_TO_RAD);
  const declRad = Math.asin(sinDecl);

  const varY = Math.tan((obliqCorrDeg / 2) * DEG_TO_RAD) ** 2;
  const longRad = geomMeanLongSunDeg * DEG_TO_RAD;
  const eqOfTimeMinutes =
    4 *
    RAD_TO_DEG *
    (varY * Math.sin(2 * longRad) -
      2 * eccentEarthOrbit * Math.sin(anomRad) +
      4 * eccentEarthOrbit * varY * Math.sin(anomRad) * Math.cos(2 * longRad) -
      0.5 * varY * varY * Math.sin(4 * longRad) -
      1.25 * eccentEarthOrbit * eccentEarthOrbit * Math.sin(2 * anomRad));

  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const trueSolarTimeMinutes = (((utcMinutes + eqOfTimeMinutes + 4 * lon) % 1440) + 1440) % 1440;
  const hourAngleDeg =
    trueSolarTimeMinutes / 4 < 0 ? trueSolarTimeMinutes / 4 + 180 : trueSolarTimeMinutes / 4 - 180;

  const latRad = lat * DEG_TO_RAD;
  const cosZenith =
    Math.sin(latRad) * Math.sin(declRad) +
    Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleDeg * DEG_TO_RAD);
  const clampedCosZenith = Math.max(-1, Math.min(1, cosZenith));
  const zenithDeg = Math.acos(clampedCosZenith) * RAD_TO_DEG;

  return 90 - zenithDeg;
}

/**
 * Classifies driving natural lighting from solar elevation angle.
 * After nautical dusk (elevation <= -12°), driving conditions are treated as dark.
 */
export function classifyLightCondition(elevationDeg: number): LightCondition {
  if (elevationDeg > 0) {
    return 'daylight';
  }
  if (elevationDeg > -6) {
    return 'civil_twilight';
  }
  if (elevationDeg > -12) {
    return 'nautical_twilight';
  }
  return 'dark';
}

export interface LightingEvaluation {
  elevationDeg: number;
  condition: LightCondition;
}

export function evaluateLighting(lat: number, lon: number, date: Date): LightingEvaluation {
  const elevationDeg = getSolarElevationDegrees(lat, lon, date);
  return {
    elevationDeg: Math.round(elevationDeg * 100) / 100,
    condition: classifyLightCondition(elevationDeg),
  };
}
