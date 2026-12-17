import {
  type CameraSnapshot,
  haversineKm,
  type LatLon,
  type RoadConditionClass,
} from '@when-should-i-travel/shared';
import { getBackendEnv } from '../config/env.js';
import type {
  RoadConditionProvider,
  RoadConditionSample,
  RoadConditionSnapshot,
  TrafficDisruption,
} from './types.js';

const DIGITRAFFIC_BASE = 'https://tie.digitraffic.fi/api';
const ROAD_MATCH_RADIUS_KM = 10;

interface ForecastSectionEntry {
  id: string;
  roadName: string;
  center: LatLon;
  forecasts: Array<{
    time: Date;
    condition: RoadConditionClass;
    slippery: boolean;
    summaryEn: string;
    summaryFi: string;
  }>;
}

interface RawTrafficMessage {
  id: string;
  situationType?: string;
  announcements?: Array<{
    language?: string;
    title?: string;
    comment?: string;
    location?: { description?: string };
  }>;
  geometry?: { coordinates?: unknown };
}

interface RawCameraFeature {
  id?: string;
  geometry?: { coordinates?: [number, number] };
  properties?: {
    id?: string;
    name?: string;
    dataUpdatedTime?: string;
    presets?: Array<{ id?: string; imageUrl?: string }>;
  };
}

function extractFirstLatLon(coordinates: unknown): LatLon | null {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return null;
  if (typeof coordinates[0] === 'number' && typeof coordinates[1] === 'number') {
    return { lon: coordinates[0], lat: coordinates[1] };
  }
  return extractFirstLatLon(coordinates[0]);
}

function mapOverallRoadCondition(value?: string): RoadConditionClass {
  if (value === 'NORMAL_CONDITION') return 'NORMAL';
  if (value === 'POOR_CONDITION') return 'POOR';
  if (value === 'EXTREMELY_POOR_CONDITION') return 'VERY_POOR';
  return 'UNKNOWN';
}

/**
 * Fintraffic Digitraffic REST API provider (CC BY 4.0, free & keyless).
 * Sends required Digitraffic-User header and Accept-Encoding: gzip.
 */
export class DigitrafficRoadProvider implements RoadConditionProvider {
  readonly name = 'digitraffic';

  private headers(): Record<string, string> {
    const env = getBackendEnv();
    return {
      'Digitraffic-User': env.DIGITRAFFIC_USER,
      'Accept-Encoding': 'gzip',
      Accept: 'application/json',
    };
  }

  private async safeFetchJson<T>(path: string): Promise<T | null> {
    try {
      const response = await fetch(`${DIGITRAFFIC_BASE}${path}`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(4500),
      });
      if (!response.ok) return null;
      return (await response.json()) as T;
    } catch {
      return null;
    }
  }

  async loadSnapshot(points: LatLon[]): Promise<RoadConditionSnapshot> {
    const [sectionsData, forecastsData, messagesData, camerasData] = await Promise.all([
      this.safeFetchJson<{
        features?: Array<{
          id?: string;
          geometry?: { coordinates?: unknown };
          properties?: { id?: string; description?: string; roadNumber?: number };
        }>;
      }>('/weather/v1/forecast-sections-simple'),
      this.safeFetchJson<{
        forecastSections?: Array<{
          id?: string;
          forecasts?: Array<{
            time?: string;
            overallRoadCondition?: string;
            forecastConditionReason?: {
              roadCondition?: string;
              frictionCondition?: string;
              precipitationCondition?: string;
            };
          }>;
        }>;
      }>('/weather/v1/forecast-sections/forecasts'),
      this.safeFetchJson<{
        features?: Array<{ properties?: RawTrafficMessage; geometry?: { coordinates?: unknown } }>;
      }>(
        '/traffic-message/v1/messages?inactiveHours=0&includeAreaGeometry=false&situationType=TRAFFIC_ANNOUNCEMENT',
      ),
      this.safeFetchJson<{ features?: RawCameraFeature[] }>('/weathercam/v1/stations'),
    ]);

    const forecastMap = new Map<string, ForecastSectionEntry['forecasts']>();
    for (const section of forecastsData?.forecastSections ?? []) {
      if (!section.id) continue;
      forecastMap.set(
        section.id,
        (section.forecasts ?? [])
          .filter((item) => Boolean(item.time))
          .map((item) => {
            const condition = mapOverallRoadCondition(item.overallRoadCondition);
            const friction = item.forecastConditionReason?.frictionCondition;
            const slippery =
              friction === 'SLIPPERY' ||
              friction === 'VERY_SLIPPERY' ||
              condition === 'POOR' ||
              condition === 'VERY_POOR';
            return {
              time: new Date(item.time ?? Date.now()),
              condition,
              slippery,
              summaryEn:
                condition === 'VERY_POOR'
                  ? 'Extremely poor road conditions forecast'
                  : condition === 'POOR'
                    ? 'Poor / slippery road conditions forecast'
                    : 'Normal road conditions',
              summaryFi:
                condition === 'VERY_POOR'
                  ? 'Erittäin huono ajokeli ennustettu'
                  : condition === 'POOR'
                    ? 'Huono tai liukas ajokeli ennustettu'
                    : 'Normaali ajokeli',
            };
          }),
      );
    }

    const sections: ForecastSectionEntry[] = [];
    for (const feature of sectionsData?.features ?? []) {
      const center = extractFirstLatLon(feature.geometry?.coordinates);
      const id = feature.properties?.id ?? feature.id;
      if (!center || !id) continue;
      // Only retain sections roughly within 35 km of any route waypoint to keep evaluation fast
      const nearRoute = points.some((pt) => haversineKm(pt, center) <= 35);
      if (!nearRoute) continue;

      sections.push({
        id,
        roadName:
          feature.properties?.description ??
          (feature.properties?.roadNumber ? `Tie ${feature.properties.roadNumber}` : 'Main road'),
        center,
        forecasts: forecastMap.get(id) ?? [],
      });
    }

    const disruptions: TrafficDisruption[] = [];
    for (const feature of messagesData?.features ?? []) {
      const center = extractFirstLatLon(feature.geometry?.coordinates);
      const props = feature.properties;
      if (!center || !props) continue;
      if (!points.some((pt) => haversineKm(pt, center) <= 18)) continue;

      const fi = props.announcements?.find((a) => a.language === 'fi') ?? props.announcements?.[0];
      const en = props.announcements?.find((a) => a.language === 'en') ?? fi;
      const titleFi = fi?.title ?? 'Liikennetiedote';
      const titleEn = en?.title ?? titleFi;
      const isMinorRoadwork = /tietyö|roadwork|maintenance/i.test(`${titleFi} ${titleEn}`);

      disruptions.push({
        id: props.id ?? `${center.lat},${center.lon}`,
        severity: isMinorRoadwork ? 'low' : 'high',
        isMinorRoadwork,
        titleEn,
        titleFi,
        detailEn: en?.comment ?? en?.location?.description ?? titleEn,
        detailFi: fi?.comment ?? fi?.location?.description ?? titleFi,
        coordinates: center,
        locationLabel: fi?.location?.description ?? 'Finnish road network',
      });
    }

    const cameras: CameraSnapshot[] = [];
    for (const feature of camerasData?.features ?? []) {
      const coords = feature.geometry?.coordinates;
      const id = feature.properties?.id ?? feature.id;
      const preset = feature.properties?.presets?.[0];
      if (!coords || !id) continue;
      const camPos: LatLon = { lon: coords[0], lat: coords[1] };
      if (!points.some((pt) => haversineKm(pt, camPos) <= 20)) continue;

      const presetId = preset?.id ?? `${id}01`;
      cameras.push({
        stationId: id,
        stationName: feature.properties?.name ?? id,
        imageUrl: preset?.imageUrl ?? `https://weathercam.digitraffic.fi/${presetId}.jpg`,
        capturedAt: feature.properties?.dataUpdatedTime ?? new Date().toISOString(),
        distanceKm: 0,
        coordinates: camPos,
      });
    }

    return {
      evaluatePoint(point: LatLon, timestamp: Date, now: Date): RoadConditionSample {
        let nearest: ForecastSectionEntry | null = null;
        let bestDist = ROAD_MATCH_RADIUS_KM;
        for (const section of sections) {
          const dist = haversineKm(point, section.center);
          if (dist < bestDist) {
            bestDist = dist;
            nearest = section;
          }
        }

        if (!nearest) {
          return { hasData: false, condition: 'UNKNOWN', slippery: false };
        }

        // Digitraffic road weather forecast covers ~12h reliably
        const hoursAhead = (timestamp.getTime() - now.getTime()) / 3_600_000;
        if (hoursAhead > 12.5 || nearest.forecasts.length === 0) {
          return {
            hasData: true,
            condition: 'NORMAL',
            slippery: false,
            roadName: nearest.roadName,
          };
        }

        let bestForecast = nearest.forecasts[0];
        let bestDiff = Number.POSITIVE_INFINITY;
        for (const fc of nearest.forecasts) {
          const diff = Math.abs(fc.time.getTime() - timestamp.getTime());
          if (diff < bestDiff) {
            bestDiff = diff;
            bestForecast = fc;
          }
        }

        if (!bestForecast) {
          return {
            hasData: true,
            condition: 'NORMAL',
            slippery: false,
            roadName: nearest.roadName,
          };
        }

        return {
          hasData: true,
          condition: bestForecast.condition,
          slippery: bestForecast.slippery,
          summaryEn: bestForecast.summaryEn,
          summaryFi: bestForecast.summaryFi,
          roadName: nearest.roadName,
        };
      },

      getDisruptionsNear(point: LatLon, radiusKm = 12): TrafficDisruption[] {
        return disruptions.filter((item) => haversineKm(point, item.coordinates) <= radiusKm);
      },

      getCamerasNear(point: LatLon, radiusKm = 15): CameraSnapshot[] {
        return cameras
          .map((cam) => ({
            ...cam,
            distanceKm: Math.round(haversineKm(point, cam.coordinates) * 10) / 10,
          }))
          .filter((cam) => cam.distanceKm <= radiusKm)
          .sort((a, b) => a.distanceKm - b.distanceKm)
          .slice(0, 2);
      },
    };
  }
}
