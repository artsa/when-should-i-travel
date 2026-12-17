import type {
  CameraSnapshot,
  GeocodeSuggestion,
  Language,
  LatLon,
  RoadConditionClass,
} from '@when-should-i-travel/shared';

export interface RouteCandidate {
  distanceMeters: number;
  durationSeconds: number;
  summary: string;
  coordinates: [number, number][];
  /** Hint indicating whether the route predominantly follows numbered main highways */
  isMainRoadCorridor: boolean;
}

export interface RoutingOptions {
  includeAlternatives?: boolean;
  preferMainRoads?: boolean;
}

/**
 * Swappable routing provider contract (v1: Mapbox; replaceable with Google Maps, HERE, ORS, AWS Location).
 */
export interface RoutingProvider {
  readonly name: string;
  getDrivingRoutes(
    origin: LatLon,
    destination: LatLon,
    options?: RoutingOptions,
  ): Promise<RouteCandidate[]>;
}

/**
 * Swappable geocoding provider contract (v1: Mapbox; replaceable with Digitransit, Google Maps, etc.).
 */
export interface GeocodingProvider {
  readonly name: string;
  autocomplete(query: string, language: Language, proximity?: LatLon): Promise<GeocodeSuggestion[]>;
  reverseGeocode(coords: LatLon, language: Language): Promise<GeocodeSuggestion | null>;
}

export interface WeatherForecastSample {
  timestamp: Date;
  temperatureC: number;
  precipitationMmPerHour: number;
  precipitationType: 'none' | 'rain' | 'sleet' | 'snow' | 'freezing_rain';
  windSpeedMs: number;
  windGustMs: number;
  visibilityMeters?: number;
}

export interface WeatherAlert {
  id: string;
  severity: 'moderate' | 'high' | 'severe';
  titleEn: string;
  titleFi: string;
  detailEn: string;
  detailFi: string;
  startTime: string;
  endTime: string;
  center: LatLon;
  radiusKm: number;
}

export interface WeatherProvider {
  readonly name: string;
  getForecastForPoints(
    points: LatLon[],
    start: Date,
    end: Date,
  ): Promise<{ samplesByPoint: WeatherForecastSample[][]; alerts: WeatherAlert[] }>;
}

export interface RoadConditionSample {
  hasData: boolean;
  condition: RoadConditionClass;
  slippery: boolean;
  roadSurfaceTempC?: number;
  summaryEn?: string;
  summaryFi?: string;
  roadName?: string;
}

export interface TrafficDisruption {
  id: string;
  severity: 'low' | 'moderate' | 'high' | 'severe';
  isMinorRoadwork: boolean;
  titleEn: string;
  titleFi: string;
  detailEn: string;
  detailFi: string;
  coordinates: LatLon;
  locationLabel: string;
}

export interface RoadConditionSnapshot {
  evaluatePoint(point: LatLon, timestamp: Date, now: Date): RoadConditionSample;
  getDisruptionsNear(point: LatLon, radiusKm?: number): TrafficDisruption[];
  getCamerasNear(point: LatLon, radiusKm?: number): CameraSnapshot[];
}

export interface RoadConditionProvider {
  readonly name: string;
  loadSnapshot(points: LatLon[]): Promise<RoadConditionSnapshot>;
}

export interface ProviderBundle {
  routing: RoutingProvider;
  geocoding: GeocodingProvider;
  weather: WeatherProvider;
  road: RoadConditionProvider;
}
