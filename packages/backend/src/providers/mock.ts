import {
  type CameraSnapshot,
  type GeocodeSuggestion,
  haversineKm,
  type Language,
  type LatLon,
} from '@when-should-i-travel/shared';
import type {
  GeocodingProvider,
  RoadConditionProvider,
  RoadConditionSample,
  RoadConditionSnapshot,
  RouteCandidate,
  RoutingOptions,
  RoutingProvider,
  TrafficDisruption,
  WeatherForecastSample,
  WeatherProvider,
} from './types.js';

const FINNISH_PLACES: GeocodeSuggestion[] = [
  {
    id: 'fi-helsinki',
    label: 'Helsinki, Mannerheimintie 1',
    secondaryLabel: '00100 Helsinki, Finland',
    coordinates: { lat: 60.1699, lon: 24.9384 },
    countryCode: 'FI',
  },
  {
    id: 'fi-tampere',
    label: 'Tampere, Hämeenkatu 10',
    secondaryLabel: '33100 Tampere, Finland',
    coordinates: { lat: 61.4978, lon: 23.761 },
    countryCode: 'FI',
  },
  {
    id: 'fi-turku',
    label: 'Turku, Kauppatori',
    secondaryLabel: '20100 Turku, Finland',
    coordinates: { lat: 60.4518, lon: 22.2666 },
    countryCode: 'FI',
  },
  {
    id: 'fi-jyvaskyla',
    label: 'Jyväskylä, Kauppakatu 20',
    secondaryLabel: '40100 Jyväskylä, Finland',
    coordinates: { lat: 62.2426, lon: 25.7473 },
    countryCode: 'FI',
  },
  {
    id: 'fi-oulu',
    label: 'Oulu, Rotuaari',
    secondaryLabel: '90100 Oulu, Finland',
    coordinates: { lat: 65.0121, lon: 25.4651 },
    countryCode: 'FI',
  },
  {
    id: 'fi-rovaniemi',
    label: 'Rovaniemi, Koskikatu 12',
    secondaryLabel: '96200 Rovaniemi, Finland',
    coordinates: { lat: 66.5039, lon: 25.7294 },
    countryCode: 'FI',
  },
  {
    id: 'fi-sysma-cottage',
    label: 'Sysmä, Pikkutie 14 (maaseututie)',
    secondaryLabel: '19700 Sysmä, Päijät-Häme, Finland',
    coordinates: { lat: 61.503, lon: 25.685 },
    countryCode: 'FI',
  },
];

function interpolateLine(
  origin: LatLon,
  destination: LatLon,
  midOffsetLon = 0,
  steps = 12,
): [number, number][] {
  const coords: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const curve = Math.sin(Math.PI * t) * midOffsetLon;
    coords.push([
      origin.lon + (destination.lon - origin.lon) * t + curve,
      origin.lat + (destination.lat - origin.lat) * t,
    ]);
  }
  return coords;
}

function isRuralSmallRoadEndpoint(point: LatLon): boolean {
  // Sysmä rural cottage test scenario triggers small-road missing data notice
  return haversineKm(point, { lat: 61.503, lon: 25.685 }) < 15;
}

/**
 * Deterministic Finnish winter mock providers for local dev, unit tests, and Playwright WebKit E2E.
 */
export class MockGeocodingProvider implements GeocodingProvider {
  readonly name = 'mock';

  async autocomplete(query: string, _language: Language): Promise<GeocodeSuggestion[]> {
    const needle = query.trim().toLowerCase();
    if (!needle) return FINNISH_PLACES;
    return FINNISH_PLACES.filter(
      (p) =>
        p.label.toLowerCase().includes(needle) ||
        (p.secondaryLabel?.toLowerCase().includes(needle) ?? false),
    );
  }

  async reverseGeocode(coords: LatLon): Promise<GeocodeSuggestion | null> {
    let closest = FINNISH_PLACES[0] ?? null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const place of FINNISH_PLACES) {
      const dist = haversineKm(coords, place.coordinates);
      if (dist < bestDist) {
        bestDist = dist;
        closest = place;
      }
    }
    return closest;
  }
}

export class MockRoutingProvider implements RoutingProvider {
  readonly name = 'mock';

  async getDrivingRoutes(
    origin: LatLon,
    destination: LatLon,
    options?: RoutingOptions,
  ): Promise<RouteCandidate[]> {
    const straightKm = Math.max(12, haversineKm(origin, destination));
    const roadKm = straightKm * 1.16;
    const isRural = isRuralSmallRoadEndpoint(origin) || isRuralSmallRoadEndpoint(destination);

    const primary: RouteCandidate = {
      distanceMeters: Math.round(roadKm * 1000),
      durationSeconds: Math.round((roadKm / (isRural ? 74 : 88)) * 3600),
      summary: isRural ? 'Seututie 314 / Pikkutie' : 'VT 3 / E12',
      coordinates: interpolateLine(origin, destination, isRural ? 0.14 : -0.05),
      isMainRoadCorridor: !isRural,
    };

    if (!options?.includeAlternatives && !options?.preferMainRoads) {
      return [primary];
    }

    const mainRoadAlt: RouteCandidate = {
      distanceMeters: Math.round(roadKm * 1.09 * 1000),
      durationSeconds: Math.round(((roadKm * 1.09) / 90) * 3600),
      summary: isRural ? 'VT 4 / E75 & KT 59 (Päätie)' : 'VT 4 / E75',
      coordinates: interpolateLine(origin, destination, -0.08),
      isMainRoadCorridor: true,
    };

    return options?.preferMainRoads ? [mainRoadAlt, primary] : [primary, mainRoadAlt];
  }
}

export class MockWeatherProvider implements WeatherProvider {
  readonly name = 'mock';

  async getForecastForPoints(points: LatLon[], start: Date, end: Date) {
    const hours = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 3_600_000) + 1);
    const samplesByPoint: WeatherForecastSample[][] = points.map((point, ptIndex) => {
      const list: WeatherForecastSample[] = [];
      for (let h = 0; h < hours; h++) {
        const ts = new Date(start.getTime() + h * 3_600_000);
        const helsinkiHour = (ts.getUTCHours() + 2) % 24;
        // Realistic Finnish winter pattern: sleet/snow band in the late afternoon (15:00–19:00),
        // crisp & clear in the late morning (09:00–13:00).
        const isStormWindow = helsinkiHour >= 15 && helsinkiHour <= 19;
        const isLightSnowWindow = helsinkiHour >= 7 && helsinkiHour <= 8;
        const northFactor = Math.max(0, (point.lat - 60) * 0.8);

        let precip = 0;
        let pType: WeatherForecastSample['precipitationType'] = 'none';
        if (isStormWindow && ptIndex >= Math.floor(points.length * 0.25)) {
          precip = 3.2;
          pType = northFactor > 1.5 ? 'snow' : 'sleet';
        } else if (isLightSnowWindow) {
          precip = 0.8;
          pType = 'snow';
        }

        list.push({
          timestamp: ts,
          temperatureC: Math.round((-0.8 - northFactor - (isStormWindow ? 0.3 : 1.4)) * 10) / 10,
          precipitationMmPerHour: precip,
          precipitationType: pType,
          windSpeedMs: isStormWindow ? 12.5 : 4.5,
          windGustMs: isStormWindow ? 18.2 : 7.5,
        });
      }
      return list;
    });

    return { samplesByPoint, alerts: [] };
  }
}

export class MockRoadConditionProvider implements RoadConditionProvider {
  readonly name = 'mock';

  async loadSnapshot(points: LatLon[]): Promise<RoadConditionSnapshot> {
    const hasRuralSmallRoad = points.some((pt) => isRuralSmallRoadEndpoint(pt));
    // Detect whether the caller chose the main-road substitute corridor (west-curved VT 4)
    const midPoint = points[Math.floor(points.length / 2)];
    const isSmallRoadRoute = hasRuralSmallRoad && (midPoint?.lon ?? 0) > 25.32;

    const mockCamera: CameraSnapshot = {
      stationId: 'C04507',
      stationName: 'VT 3 Hämeenlinna / Linnatuuli',
      imageUrl: 'https://weathercam.digitraffic.fi/C0450701.jpg',
      capturedAt: new Date().toISOString(),
      distanceKm: 1.8,
      coordinates: midPoint ?? { lat: 60.95, lon: 24.55 },
    };

    const mockDisruptions: TrafficDisruption[] = midPoint
      ? [
          {
            id: 'mock-rw-1',
            severity: 'low',
            isMinorRoadwork: true,
            titleEn: 'Winter road maintenance convoy',
            titleFi: 'Talvikunnossapidon suolaus- ja aurauskalusto',
            detailEn: 'Slow-moving maintenance vehicle operating on the right lane.',
            detailFi: 'Hitaasti liikkuva kunnossapitoajoneuvo oikealla kaistalla.',
            coordinates: midPoint,
            locationLabel: 'VT 3 / Hämeenlinna',
          },
        ]
      : [];

    return {
      evaluatePoint(point: LatLon, timestamp: Date, now: Date): RoadConditionSample {
        // Simulate missing Digitraffic data on rural smaller roads for >50% of the route
        if (isSmallRoadRoute && point.lat > 60.8) {
          return { hasData: false, condition: 'UNKNOWN', slippery: false };
        }

        const hoursAhead = (timestamp.getTime() - now.getTime()) / 3_600_000;
        const helsinkiHour = (timestamp.getUTCHours() + 2) % 24;
        if (hoursAhead > 12.5) {
          return { hasData: true, condition: 'NORMAL', slippery: false, roadName: 'VT 3 / E12' };
        }

        if (helsinkiHour >= 15 && helsinkiHour <= 19) {
          return {
            hasData: true,
            condition: 'POOR',
            slippery: true,
            roadSurfaceTempC: -1.2,
            summaryEn: 'Slippery slush & sleet accumulating on carriageway',
            summaryFi: 'Liukas sohjo ja räntä kertyvät ajoradalle',
            roadName: isSmallRoadRoute ? 'VT 4 / E75' : 'VT 3 / E12',
          };
        }

        return {
          hasData: true,
          condition: 'NORMAL',
          slippery: false,
          roadSurfaceTempC: -2.4,
          summaryEn: 'Normal winter driving conditions',
          summaryFi: 'Normaali talvikeli',
          roadName: hasRuralSmallRoad ? 'VT 4 / E75' : 'VT 3 / E12',
        };
      },

      getDisruptionsNear(point: LatLon, radiusKm = 15): TrafficDisruption[] {
        return mockDisruptions.filter((d) => haversineKm(point, d.coordinates) <= radiusKm);
      },

      getCamerasNear(point: LatLon, radiusKm = 35): CameraSnapshot[] {
        const dist = haversineKm(point, mockCamera.coordinates);
        if (dist > radiusKm) return [];
        return [{ ...mockCamera, distanceKm: Math.round(dist * 10) / 10 }];
      },
    };
  }
}
