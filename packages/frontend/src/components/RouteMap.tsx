import { Badge, Card, Group, Text, useComputedColorScheme } from '@mantine/core';
import type {
  CameraSnapshot,
  PlanTripResponse,
  RouteSegmentRisk,
  TranslationCatalog,
} from '@when-should-i-travel/shared';
import { Camera } from 'lucide-react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useEffect, useMemo, useRef } from 'react';
import { getRuntimeConfig } from '../services/runtimeConfig.js';
import { getTierColorHex } from '../theme/calciteTheme.js';

interface RouteMapProps {
  t: TranslationCatalog;
  plan: PlanTripResponse;
  segments: RouteSegmentRisk[];
  cameras: CameraSnapshot[];
  onSelectCamera?: (camera: CameraSnapshot) => void;
}

/**
 * Swappable map renderer adapter.
 * Uses Mapbox GL JS when a Mapbox public token is set; gracefully renders a crisp
 * Calcite SVG corridor preview in offline mock mode and headless WebKit tests.
 */
export function RouteMap({ t, plan, segments, cameras, onSelectCamera }: RouteMapProps) {
  const colorScheme = useComputedColorScheme('light');
  const isDark = colorScheme === 'dark';
  const mapboxToken = getRuntimeConfig().mapboxPublicToken;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);

  const shouldRenderMapbox = Boolean(mapboxToken && !mapboxToken.includes('your_'));

  useEffect(() => {
    if (!shouldRenderMapbox || !containerRef.current || !mapboxToken) return;

    mapboxgl.accessToken = mapboxToken;
    const coords = plan.route.coordinates;
    const first = coords[0] ?? [24.9384, 60.1699];

    const map = new mapboxgl.Map({
      container: containerRef.current,
      style: isDark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11',
      center: first,
      zoom: 6.5,
    });
    mapRef.current = map;

    map.on('load', () => {
      const bounds = new mapboxgl.LngLatBounds();
      for (const c of coords) bounds.extend(c);
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, { padding: 44, duration: 400 });
      }

      segments.forEach((seg, idx) => {
        const sourceId = `seg-${idx}`;
        map.addSource(sourceId, {
          type: 'geojson',
          data: {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: seg.coordinates,
            },
          },
        });
        map.addLayer({
          id: sourceId,
          type: 'line',
          source: sourceId,
          layout: { 'line-join': 'round', 'line-cap': 'round' },
          paint: {
            'line-color': getTierColorHex(seg.tier, isDark),
            'line-width': seg.hasRoadConditionData ? 6 : 4,
            ...(seg.hasRoadConditionData ? {} : { 'line-dasharray': [2, 2] }),
          },
        });
      });

      for (const cam of cameras) {
        const markerEl = document.createElement('button');
        markerEl.type = 'button';
        markerEl.title = cam.stationName;
        markerEl.style.width = '24px';
        markerEl.style.height = '24px';
        markerEl.style.borderRadius = '50%';
        markerEl.style.border = '2px solid #FFFFFF';
        markerEl.style.background = '#FD7B41';
        markerEl.style.cursor = 'pointer';
        markerEl.onclick = () => onSelectCamera?.(cam);

        new mapboxgl.Marker({ element: markerEl })
          .setLngLat([cam.coordinates.lon, cam.coordinates.lat])
          .addTo(map);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [
    cameras,
    isDark,
    mapboxToken,
    onSelectCamera,
    plan.route.coordinates,
    segments,
    shouldRenderMapbox,
  ]);

  // Precompute normalized SVG projection for offline / zero-token fallback
  const svgProjection = useMemo(() => {
    const coords = plan.route.coordinates;
    if (coords.length === 0) return null;
    let minLon = Number.POSITIVE_INFINITY;
    let maxLon = Number.NEGATIVE_INFINITY;
    let minLat = Number.POSITIVE_INFINITY;
    let maxLat = Number.NEGATIVE_INFINITY;
    for (const [lon, lat] of coords) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const padLon = Math.max(0.15, (maxLon - minLon) * 0.18);
    const padLat = Math.max(0.12, (maxLat - minLat) * 0.18);
    minLon -= padLon;
    maxLon += padLon;
    minLat -= padLat;
    maxLat += padLat;

    const project = (lon: number, lat: number): [number, number] => {
      const x = ((lon - minLon) / Math.max(0.001, maxLon - minLon)) * 560 + 20;
      const y = (1 - (lat - minLat) / Math.max(0.001, maxLat - minLat)) * 240 + 20;
      return [x, y];
    };
    return { project };
  }, [plan.route.coordinates]);

  return (
    <Card p="sm">
      <Group justify="space-between" mb="xs" wrap="wrap" gap="xs">
        <Group gap="xs">
          <Text fw={600} size="sm">
            {plan.route.summary}
          </Text>
          <Text size="xs" c="dimmed" className="tabular-nums">
            {Math.round(plan.route.distanceMeters / 1000)} km ·{' '}
            {Math.round(plan.route.durationSeconds / 60)} min
          </Text>
        </Group>
        {plan.route.isMainRoadSubstitute && (
          <Badge color="calciteEmber" variant="light" size="sm">
            {t.usingMainRoadSubstituteBadge}
          </Badge>
        )}
      </Group>

      {shouldRenderMapbox ? (
        <div
          ref={containerRef}
          style={{ width: '100%', height: 280, borderRadius: 12, overflow: 'hidden' }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            height: 280,
            borderRadius: 12,
            background: isDark ? '#24272B' : '#ECEAE8',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {svgProjection && (
            <svg
              viewBox="0 0 600 280"
              style={{ width: '100%', height: '100%' }}
              role="img"
              aria-label={`${plan.origin.label} to ${plan.destination.label}`}
            >
              {segments.map((seg) => {
                const pts = seg.coordinates
                  .map(([lon, lat]) => svgProjection.project(lon, lat).join(','))
                  .join(' ');
                return (
                  <polyline
                    key={`${seg.fromIndex}-${seg.toIndex}-${seg.fromKm}`}
                    points={pts}
                    fill="none"
                    stroke={getTierColorHex(seg.tier, isDark)}
                    strokeWidth={seg.hasRoadConditionData ? 6 : 4}
                    strokeDasharray={seg.hasRoadConditionData ? undefined : '8 6'}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                );
              })}

              {(() => {
                const [ox, oy] = svgProjection.project(plan.origin.lon, plan.origin.lat);
                const [dx, dy] = svgProjection.project(plan.destination.lon, plan.destination.lat);
                return (
                  <>
                    <circle
                      cx={ox}
                      cy={oy}
                      r={7}
                      fill="#3C4044"
                      stroke="#FFFFFF"
                      strokeWidth={2.5}
                    />
                    <circle
                      cx={dx}
                      cy={dy}
                      r={7}
                      fill="#FD7B41"
                      stroke="#FFFFFF"
                      strokeWidth={2.5}
                    />
                  </>
                );
              })()}
            </svg>
          )}

          {cameras.length > 0 && (
            <Group gap="xs" style={{ position: 'absolute', bottom: 10, right: 10 }}>
              {cameras.slice(0, 2).map((cam) => (
                <Badge
                  key={cam.stationId}
                  leftSection={<Camera size={12} />}
                  color="calciteEmber"
                  variant="filled"
                  style={{ cursor: 'pointer', color: '#1E2023' }}
                  onClick={() => onSelectCamera?.(cam)}
                >
                  {cam.stationName}
                </Badge>
              ))}
            </Group>
          )}
        </div>
      )}
    </Card>
  );
}
