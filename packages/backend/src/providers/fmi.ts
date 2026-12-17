import type { LatLon } from '@when-should-i-travel/shared';
import type { WeatherAlert, WeatherForecastSample, WeatherProvider } from './types.js';

const FMI_WFS_BASE = 'https://opendata.fmi.fi/wfs';

function classifyPrecipitationType(
  precipMm: number,
  tempC: number,
  weatherSymbol?: number,
): WeatherForecastSample['precipitationType'] {
  if (precipMm <= 0.05) return 'none';
  // FMI SmartSymbol / WeatherSymbol3 freezing/sleet heuristics
  if (weatherSymbol && [61, 62, 63, 64].includes(weatherSymbol)) return 'freezing_rain';
  if (tempC <= -1.5) return 'snow';
  if (tempC <= 1.2) return 'sleet';
  return 'rain';
}

function parseSimpleWfsSamples(xml: string): WeatherForecastSample[] {
  const byTime = new Map<
    string,
    { temp?: number; precip?: number; wind?: number; gust?: number; symbol?: number }
  >();

  const elementRegex =
    /<BsWfs:BsWfsElement[\s\S]*?<BsWfs:Time>([^<]+)<\/BsWfs:Time>[\s\S]*?<BsWfs:ParameterName>([^<]+)<\/BsWfs:ParameterName>[\s\S]*?<BsWfs:ParameterValue>([^<]+)<\/BsWfs:ParameterValue>[\s\S]*?<\/BsWfs:BsWfsElement>/g;

  for (const match of xml.matchAll(elementRegex)) {
    const time = match[1];
    const name = match[2];
    const rawValue = Number(match[3]);
    if (!time || !name || Number.isNaN(rawValue)) continue;

    const entry = byTime.get(time) ?? {};
    if (name === 'Temperature') entry.temp = rawValue;
    else if (name === 'Precipitation1h') entry.precip = rawValue;
    else if (name === 'WindSpeedMS') entry.wind = rawValue;
    else if (name === 'WindGust') entry.gust = rawValue;
    else if (name === 'WeatherSymbol3') entry.symbol = rawValue;
    byTime.set(time, entry);
  }

  return [...byTime.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([time, values]) => {
      const temp = values.temp ?? 0;
      const precip = values.precip ?? 0;
      return {
        timestamp: new Date(time),
        temperatureC: temp,
        precipitationMmPerHour: precip,
        precipitationType: classifyPrecipitationType(precip, temp, values.symbol),
        windSpeedMs: values.wind ?? 0,
        windGustMs: values.gust ?? (values.wind ?? 0) * 1.35,
      };
    });
}

/**
 * Finnish Meteorological Institute (FMI) Open Data WFS provider (CC BY 4.0, no API key required).
 */
export class FmiWeatherProvider implements WeatherProvider {
  readonly name = 'fmi';

  async getForecastForPoints(
    points: LatLon[],
    start: Date,
    end: Date,
  ): Promise<{ samplesByPoint: WeatherForecastSample[][]; alerts: WeatherAlert[] }> {
    // Query at most 6 representative corridor points to respect FMI open-data rate fairness
    const stride = Math.max(1, Math.ceil(points.length / 6));
    const sampledIndices: number[] = [];
    for (let i = 0; i < points.length; i += stride) {
      sampledIndices.push(i);
    }
    if (sampledIndices[sampledIndices.length - 1] !== points.length - 1 && points.length > 0) {
      sampledIndices.push(points.length - 1);
    }

    const fetched = await Promise.all(
      sampledIndices.map(async (idx) => {
        const point = points[idx];
        if (!point) return { idx, samples: [] as WeatherForecastSample[] };
        const params = new URLSearchParams({
          service: 'WFS',
          version: '2.0.0',
          request: 'getFeature',
          storedquery_id: 'fmi::forecast::harmonie::surface::point::simple',
          latlon: `${point.lat.toFixed(4)},${point.lon.toFixed(4)}`,
          starttime: start.toISOString(),
          endtime: end.toISOString(),
          timestep: '60',
          parameters: 'Temperature,Precipitation1h,WindSpeedMS,WindGust,WeatherSymbol3',
        });

        try {
          const response = await fetch(`${FMI_WFS_BASE}?${params.toString()}`, {
            signal: AbortSignal.timeout(4500),
          });
          if (!response.ok) {
            return { idx, samples: [] as WeatherForecastSample[] };
          }
          const xml = await response.text();
          return { idx, samples: parseSimpleWfsSamples(xml) };
        } catch {
          return { idx, samples: [] as WeatherForecastSample[] };
        }
      }),
    );

    const samplesByPoint: WeatherForecastSample[][] = points.map((_, i) => {
      let nearest = fetched[0];
      let bestDist = Number.POSITIVE_INFINITY;
      for (const item of fetched) {
        const dist = Math.abs(item.idx - i);
        if (dist < bestDist) {
          bestDist = dist;
          nearest = item;
        }
      }
      return nearest?.samples ?? [];
    });

    return { samplesByPoint, alerts: [] };
  }
}
