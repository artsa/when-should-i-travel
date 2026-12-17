import type { GeocodeSuggestion, Language, LatLon } from '@when-should-i-travel/shared';
import { z } from 'zod';
import { getMapboxSecretToken } from '../config/env.js';
import type {
  GeocodingProvider,
  RouteCandidate,
  RoutingOptions,
  RoutingProvider,
} from './types.js';

const MapboxDirectionsSchema = z.object({
  routes: z.array(
    z.object({
      distance: z.number(),
      duration: z.number(),
      legs: z
        .array(
          z.object({
            summary: z.string().optional(),
          }),
        )
        .optional(),
      geometry: z.object({
        type: z.literal('LineString'),
        coordinates: z.array(z.tuple([z.number(), z.number()])),
      }),
    }),
  ),
});

const MapboxGeocodeSchema = z.object({
  features: z.array(
    z.object({
      id: z.string(),
      geometry: z.object({
        coordinates: z.tuple([z.number(), z.number()]),
      }),
      properties: z.object({
        full_address: z.string().optional(),
        name: z.string().optional(),
        place_formatted: z.string().optional(),
        context: z
          .object({
            country: z.object({ country_code: z.string().optional() }).optional(),
          })
          .optional(),
      }),
    }),
  ),
});

const MAIN_ROAD_REGEX = /\b(VT\s?\d+|KT\s?\d+|E\d+|Valtatie|Kantatie|Moottoritie|Kehä)\b/i;

export class MapboxRoutingProvider implements RoutingProvider {
  readonly name = 'mapbox';

  async getDrivingRoutes(
    origin: LatLon,
    destination: LatLon,
    options?: RoutingOptions,
  ): Promise<RouteCandidate[]> {
    const token = await getMapboxSecretToken();
    const coordinates = `${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
    const params = new URLSearchParams({
      geometries: 'geojson',
      overview: 'full',
      alternatives: options?.includeAlternatives || options?.preferMainRoads ? 'true' : 'false',
      access_token: token,
    });

    if (options?.preferMainRoads) {
      // Exclude unpaved minor roads when looking for a monitored main-road substitute
      params.set('exclude', 'unpaved');
    }

    const url = `https://api.mapbox.com/directions/v5/mapbox/driving/${coordinates}?${params.toString()}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Mapbox Directions error (${response.status})`);
    }

    const parsed = MapboxDirectionsSchema.parse(await response.json());
    return parsed.routes.map((route) => {
      const summary = route.legs?.[0]?.summary || 'Driving route';
      return {
        distanceMeters: Math.round(route.distance),
        durationSeconds: Math.round(route.duration),
        summary,
        coordinates: route.geometry.coordinates,
        isMainRoadCorridor: MAIN_ROAD_REGEX.test(summary),
      };
    });
  }
}

export class MapboxGeocodingProvider implements GeocodingProvider {
  readonly name = 'mapbox';

  async autocomplete(
    query: string,
    language: Language,
    proximity?: LatLon,
  ): Promise<GeocodeSuggestion[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      return [];
    }

    const token = await getMapboxSecretToken();
    const params = new URLSearchParams({
      q: trimmed,
      country: 'fi',
      language,
      limit: '6',
      autocomplete: 'true',
      access_token: token,
    });
    if (proximity) {
      params.set('proximity', `${proximity.lon},${proximity.lat}`);
    }

    const url = `https://api.mapbox.com/search/geocode/v6/forward?${params.toString()}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Mapbox Geocoding error (${response.status})`);
    }

    const parsed = MapboxGeocodeSchema.parse(await response.json());
    return parsed.features.map((feature) => ({
      id: feature.id,
      label: feature.properties.full_address ?? feature.properties.name ?? trimmed,
      secondaryLabel: feature.properties.place_formatted,
      coordinates: {
        lon: feature.geometry.coordinates[0],
        lat: feature.geometry.coordinates[1],
      },
      countryCode: feature.properties.context?.country?.country_code?.toUpperCase() ?? 'FI',
    }));
  }

  async reverseGeocode(coords: LatLon, language: Language): Promise<GeocodeSuggestion | null> {
    const token = await getMapboxSecretToken();
    const params = new URLSearchParams({
      longitude: String(coords.lon),
      latitude: String(coords.lat),
      language,
      limit: '1',
      access_token: token,
    });

    const url = `https://api.mapbox.com/search/geocode/v6/reverse?${params.toString()}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Mapbox Reverse Geocoding error (${response.status})`);
    }

    const parsed = MapboxGeocodeSchema.parse(await response.json());
    const feature = parsed.features[0];
    if (!feature) {
      return null;
    }

    return {
      id: feature.id,
      label: feature.properties.full_address ?? feature.properties.name ?? 'Current location',
      secondaryLabel: feature.properties.place_formatted,
      coordinates: {
        lon: feature.geometry.coordinates[0],
        lat: feature.geometry.coordinates[1],
      },
      countryCode: feature.properties.context?.country?.country_code?.toUpperCase() ?? 'FI',
    };
  }
}
