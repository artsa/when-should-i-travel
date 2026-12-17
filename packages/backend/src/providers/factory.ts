import { getBackendEnv } from '../config/env.js';
import { DigitrafficRoadProvider } from './digitraffic.js';
import { FmiWeatherProvider } from './fmi.js';
import { MapboxGeocodingProvider, MapboxRoutingProvider } from './mapbox.js';
import {
  MockGeocodingProvider,
  MockRoadConditionProvider,
  MockRoutingProvider,
  MockWeatherProvider,
} from './mock.js';
import type { ProviderBundle } from './types.js';

export function createProviders(): ProviderBundle {
  const env = getBackendEnv();
  if (env.USE_MOCK_PROVIDERS || env.ROUTING_PROVIDER === 'mock') {
    return {
      routing: new MockRoutingProvider(),
      geocoding: new MockGeocodingProvider(),
      weather: new MockWeatherProvider(),
      road: new MockRoadConditionProvider(),
    };
  }

  return {
    routing: new MapboxRoutingProvider(),
    geocoding: new MapboxGeocodingProvider(),
    weather: new FmiWeatherProvider(),
    road: new DigitrafficRoadProvider(),
  };
}
