import {
  ActionIcon,
  Badge,
  Card,
  Group,
  Text,
  Tooltip,
  useComputedColorScheme,
} from '@mantine/core';
import type {
  CameraSnapshot,
  PlanTripResponse,
  RouteSegmentRisk,
  TranslationCatalog,
} from '@when-should-i-travel/shared';
import { Camera, Maximize2 } from 'lucide-react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { getRuntimeConfig } from '../services/runtimeConfig.js';
import { getScoreColorHex } from '../theme/calciteTheme.js';

interface RouteMapProps {
  t: TranslationCatalog;
  plan: PlanTripResponse;
  segments: RouteSegmentRisk[];
  cameras: CameraSnapshot[];
  onSelectCamera?: (camera: CameraSnapshot) => void;
}

const MAP_HEIGHT = 'clamp(420px, 60vh, 680px)';

// Geographic bounding box covering mainland Finland + Åland with comfortable margin
const FINLAND_MAX_BOUNDS: [[number, number], [number, number]] = [
  [18.5, 59.0], // Southwest (south of Åland / Hanko)
  [32.5, 70.5], // Northeast (north of Utsjoki / eastern border)
];

/**
 * Distinguishes trackpad two-finger pan gestures from mouse wheel zooming.
 * - Trackpad pinch emits `wheel` with `ctrlKey` / `metaKey` (handled by Mapbox zoom).
 * - Mouse wheel emits line/page deltas (`deltaMode !== 0`) or discrete large `deltaY` steps.
 * - Trackpad two-finger swipe emits pixel deltas with horizontal movement or small `deltaY`.
 */
function isTrackpadPanEvent(event: WheelEvent): boolean {
  if (event.ctrlKey || event.metaKey) return false;
  if (event.deltaMode !== 0) return false;
  return event.deltaX !== 0 || (event.deltaY !== 0 && Math.abs(event.deltaY) < 40);
}

function createEndpointMarker(color: string, label: string): HTMLDivElement {
  const el = document.createElement('div');
  el.setAttribute('aria-label', label);
  el.title = label;
  el.style.width = '14px';
  el.style.height = '14px';
  el.style.borderRadius = '50%';
  el.style.background = color;
  el.style.border = '2.5px solid #FFFFFF';
  el.style.boxShadow = '0 1px 4px rgba(0, 0, 0, 0.35)';
  return el;
}

/**
 * Swappable map renderer adapter.
 * Uses Mapbox GL JS when a Mapbox public token is set; gracefully renders a crisp,
 * aspect-accurate Calcite SVG corridor preview in offline mock mode and headless WebKit tests.
 */
export function RouteMap({ t, plan, segments, cameras, onSelectCamera }: RouteMapProps) {
  const colorScheme = useComputedColorScheme('light');
  const isDark = colorScheme === 'dark';
  const mapboxToken = getRuntimeConfig().mapboxPublicToken;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<mapboxgl.Map | null>(null);

  const shouldRenderMapbox = Boolean(mapboxToken && !mapboxToken.includes('your_'));

  const fitRouteBounds = useCallback(
    (map: mapboxgl.Map, animate: boolean) => {
      const bounds = new mapboxgl.LngLatBounds();
      for (const c of plan.route.coordinates) bounds.extend(c);
      if (!bounds.isEmpty()) {
        map.fitBounds(bounds, {
          padding: { top: 48, bottom: 48, left: 48, right: 56 },
          duration: animate ? 350 : 0,
          maxZoom: 13,
        });
      }
    },
    [plan.route.coordinates],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!shouldRenderMapbox || !container || !mapboxToken) return;

    mapboxgl.accessToken = mapboxToken;
    const coords = plan.route.coordinates;
    const first = coords[0] ?? [24.9384, 60.1699];

    const map = new mapboxgl.Map({
      container,
      style: isDark ? 'mapbox://styles/mapbox/dark-v11' : 'mapbox://styles/mapbox/light-v11',
      center: first,
      zoom: 6.5,
      minZoom: 4.5,
      maxBounds: FINLAND_MAX_BOUNDS,
      pitch: 0,
      maxPitch: 0,
      dragRotate: false,
      dragPan: true,
      scrollZoom: true,
      touchZoomRotate: true,
    });
    map.touchZoomRotate.disableRotation();
    map.addControl(new mapboxgl.NavigationControl({ showCompass: false }), 'top-right');
    mapRef.current = map;

    // Intercept trackpad two-finger swipes to pan instead of zooming, while keeping
    // trackpad pinch (ctrlKey) and mouse scroll wheel as zoom.
    const handleWheel = (event: WheelEvent) => {
      if (!isTrackpadPanEvent(event)) return;
      event.preventDefault();
      event.stopPropagation();
      map.panBy([event.deltaX, event.deltaY], { duration: 0 });
    };
    container.addEventListener('wheel', handleWheel, { passive: false, capture: true });

    // Keep Mapbox canvas crisp across viewport/orientation changes (iPhone/iPad/MacBook)
    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(container);

    map.on('load', () => {
      fitRouteBounds(map, false);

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
            'line-color': getScoreColorHex(seg.score, isDark),
            'line-width': seg.hasRoadConditionData ? 6 : 4,
            ...(seg.hasRoadConditionData ? {} : { 'line-dasharray': [2, 2] }),
          },
        });
      });

      new mapboxgl.Marker({ element: createEndpointMarker('#3C4044', plan.origin.label) })
        .setLngLat([plan.origin.lon, plan.origin.lat])
        .addTo(map);
      new mapboxgl.Marker({ element: createEndpointMarker('#FD7B41', plan.destination.label) })
        .setLngLat([plan.destination.lon, plan.destination.lat])
        .addTo(map);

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
      resizeObserver.disconnect();
      container.removeEventListener('wheel', handleWheel, { capture: true });
      map.remove();
      mapRef.current = null;
    };
  }, [
    cameras,
    fitRouteBounds,
    isDark,
    mapboxToken,
    onSelectCamera,
    plan.destination.label,
    plan.destination.lat,
    plan.destination.lon,
    plan.origin.label,
    plan.origin.lat,
    plan.origin.lon,
    plan.route.coordinates,
    segments,
    shouldRenderMapbox,
  ]);

  // Aspect-accurate Mercator-approximated SVG projection (scaled by cos(lat) for Finland)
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

    const meanLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const lonScale = Math.max(0.25, Math.cos(meanLatRad));
    const spanX = Math.max(0.05, (maxLon - minLon) * lonScale);
    const spanY = Math.max(0.05, maxLat - minLat);

    const viewW = 600;
    const viewH = 480;
    const pad = 40;
    const scale = Math.min((viewW - pad * 2) / spanX, (viewH - pad * 2) / spanY);
    const offsetX = (viewW - spanX * scale) / 2;
    const offsetY = (viewH - spanY * scale) / 2;

    const project = (lon: number, lat: number): [number, number] => {
      const x = offsetX + (lon - minLon) * lonScale * scale;
      const y = offsetY + (maxLat - lat) * scale;
      return [x, y];
    };
    return { project, viewW, viewH };
  }, [plan.route.coordinates]);

  const spectrumGradient = isDark
    ? 'linear-gradient(90deg, #F05252 0%, #FD7B41 35%, #F5C542 65%, #9AD63E 82%, #34D399 100%)'
    : 'linear-gradient(90deg, #C92A2A 0%, #FD7B41 35%, #D99B16 65%, #74B224 82%, #1C964A 100%)';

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
        <div style={{ position: 'relative', width: '100%', height: MAP_HEIGHT }}>
          <div
            ref={containerRef}
            style={{
              width: '100%',
              height: '100%',
              borderRadius: 12,
              overflow: 'hidden',
              touchAction: 'none',
            }}
          />
          <Tooltip label={t.fitRouteLabel} withArrow>
            <ActionIcon
              variant="default"
              size="md"
              radius="md"
              aria-label={t.fitRouteLabel}
              onClick={() => {
                if (mapRef.current) fitRouteBounds(mapRef.current, true);
              }}
              style={{
                position: 'absolute',
                top: 84,
                right: 10,
                boxShadow: '0 1px 4px rgba(0, 0, 0, 0.25)',
              }}
            >
              <Maximize2 size={15} />
            </ActionIcon>
          </Tooltip>
        </div>
      ) : (
        <div
          style={{
            width: '100%',
            height: MAP_HEIGHT,
            borderRadius: 12,
            background: isDark ? '#24272B' : '#ECEAE8',
            position: 'relative',
            overflow: 'hidden',
          }}
        >
          {svgProjection && (
            <svg
              viewBox={`0 0 ${svgProjection.viewW} ${svgProjection.viewH}`}
              preserveAspectRatio="xMidYMid meet"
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
                    stroke={getScoreColorHex(seg.score, isDark)}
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

      {/* Map Legend: line style (road data coverage) + continuous 0–100 safety score spectrum */}
      <Group justify="space-between" align="center" mt="xs" gap="md" wrap="wrap">
        <Group gap="md" wrap="wrap">
          <Group gap={6} wrap="nowrap">
            <svg width={26} height={10} aria-hidden="true">
              <line
                x1={0}
                y1={5}
                x2={26}
                y2={5}
                stroke={isDark ? '#D1D5DB' : '#3C4044'}
                strokeWidth={3}
                strokeLinecap="round"
              />
            </svg>
            <Text size="xs" c="dimmed">
              {t.legendSolidLine}
            </Text>
          </Group>

          <Group gap={6} wrap="nowrap">
            <svg width={26} height={10} aria-hidden="true">
              <line
                x1={0}
                y1={5}
                x2={26}
                y2={5}
                stroke={isDark ? '#D1D5DB' : '#3C4044'}
                strokeWidth={3}
                strokeDasharray="5 4"
                strokeLinecap="round"
              />
            </svg>
            <Text size="xs" c="dimmed">
              {t.legendDashedLine}
            </Text>
          </Group>
        </Group>

        <Group gap={6} wrap="nowrap">
          <Text size="xs" c="dimmed">
            {t.legendScoreLabel}
          </Text>
          <Text size="xs" c="dimmed" className="tabular-nums">
            0
          </Text>
          <div
            role="img"
            aria-label="0 to 100 safety score color scale from red to green"
            style={{
              width: 96,
              height: 8,
              borderRadius: 999,
              background: spectrumGradient,
            }}
          />
          <Text size="xs" c="dimmed" className="tabular-nums">
            100
          </Text>
        </Group>
      </Group>
    </Card>
  );
}
