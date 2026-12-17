import {
  classifySafetyTier,
  type DepartureSlot,
  evaluateLighting,
  generateCandidateDepartureSlots,
  type HazardEvent,
  type LightCondition,
  type PlanTripRequest,
  type PlanTripResponse,
  pickRecommendedSlotIndex,
  type RouteSegmentRisk,
  type SampledWaypoint,
  sampleRouteWaypoints,
  scoreHazards,
} from '@when-should-i-travel/shared';
import type {
  ProviderBundle,
  RoadConditionSnapshot,
  RouteCandidate,
  WeatherForecastSample,
} from '../providers/types.js';

const ROAD_COVERAGE_COMPLETE_THRESHOLD_PCT = 75;

function findNearestWeatherSample(
  samples: WeatherForecastSample[],
  timestamp: Date,
): WeatherForecastSample | null {
  let best: WeatherForecastSample | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;
  for (const sample of samples) {
    const diff = Math.abs(sample.timestamp.getTime() - timestamp.getTime());
    if (diff < bestDiff) {
      bestDiff = diff;
      best = sample;
    }
  }
  return best;
}

function measureRoadCoverage(
  waypoints: SampledWaypoint[],
  roadSnapshot: RoadConditionSnapshot,
  now: Date,
): { coveredWaypoints: number; coveragePct: number } {
  if (waypoints.length === 0) {
    return { coveredWaypoints: 0, coveragePct: 0 };
  }
  let coveredWaypoints = 0;
  for (const wp of waypoints) {
    const check = roadSnapshot.evaluatePoint({ lat: wp.lat, lon: wp.lon }, now, now);
    if (check.hasData) {
      coveredWaypoints++;
    }
  }
  return {
    coveredWaypoints,
    coveragePct: Math.round((coveredWaypoints / waypoints.length) * 100),
  };
}

/**
 * Evaluates a trip across bounded 30-minute departure slots using weather, Digitraffic road
 * conditions, traffic disruptions, road cameras, and local solar elevation (nautical dusk).
 */
export async function executePlanTrip(
  request: PlanTripRequest,
  providers: ProviderBundle,
  now = new Date(),
): Promise<PlanTripResponse> {
  const routes = await providers.routing.getDrivingRoutes(
    { lat: request.origin.lat, lon: request.origin.lon },
    { lat: request.destination.lat, lon: request.destination.lon },
    {
      includeAlternatives: request.preferMainRoads,
      preferMainRoads: request.preferMainRoads,
    },
  );

  if (routes.length === 0) {
    throw new Error('No driving route found between the selected Finnish addresses');
  }

  let selectedRoute: RouteCandidate = routes[0] as RouteCandidate;
  let waypoints = sampleRouteWaypoints(selectedRoute.coordinates, selectedRoute.durationSeconds);
  let roadSnapshot = await providers.road.loadSnapshot(
    waypoints.map((wp) => ({ lat: wp.lat, lon: wp.lon })),
  );
  let coverage = measureRoadCoverage(waypoints, roadSnapshot, now);

  // When the user explicitly asks for a main-road substitute, score alternative routes by
  // Digitraffic road-condition coverage so they get monitored highways.
  if (request.preferMainRoads && routes.length > 1) {
    let bestCoverage = coverage;
    for (const candidate of routes.slice(1)) {
      const candidateWaypoints = sampleRouteWaypoints(
        candidate.coordinates,
        candidate.durationSeconds,
      );
      const candidateSnapshot = await providers.road.loadSnapshot(
        candidateWaypoints.map((wp) => ({ lat: wp.lat, lon: wp.lon })),
      );
      const candidateCoverage = measureRoadCoverage(candidateWaypoints, candidateSnapshot, now);
      if (
        candidateCoverage.coveragePct > bestCoverage.coveragePct ||
        (candidateCoverage.coveragePct === bestCoverage.coveragePct &&
          candidate.isMainRoadCorridor &&
          !selectedRoute.isMainRoadCorridor)
      ) {
        selectedRoute = candidate;
        waypoints = candidateWaypoints;
        roadSnapshot = candidateSnapshot;
        bestCoverage = candidateCoverage;
      }
    }
    coverage = bestCoverage;
  }

  const slotWindow = generateCandidateDepartureSlots({
    now,
    durationSeconds: selectedRoute.durationSeconds,
    horizonHours: request.horizonHours,
    earliestStartTime: request.earliestStartTime ?? null,
    latestArrivalTime: request.latestArrivalTime ?? null,
  });

  const endHorizon = new Date(
    now.getTime() + request.horizonHours * 3_600_000 + selectedRoute.durationSeconds * 1000,
  );
  const weatherData = await providers.weather.getForecastForPoints(
    waypoints.map((wp) => ({ lat: wp.lat, lon: wp.lon })),
    now,
    endHorizon,
  );

  const slots: DepartureSlot[] = slotWindow.candidates.map((candidate) => {
    const hazards: HazardEvent[] = [];
    const segments: RouteSegmentRisk[] = [];
    const seenDisruptionIds = new Set<string>();

    let darkMinutes = 0;
    let twilightMinutes = 0;
    let daylightMinutes = 0;
    let estimatedDelayMinutes = 0;
    let darkStartOffset: number | null = null;
    let darkEndOffset = 0;
    let darkFromKm = 0;
    let darkToKm = 0;
    let darkCoord = { lat: request.origin.lat, lon: request.origin.lon };

    const sliceMinutes = selectedRoute.durationSeconds / 60 / Math.max(1, waypoints.length);

    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      if (!wp) continue;
      const passageTime = new Date(candidate.departure.getTime() + wp.cumulativeSeconds * 1000);
      const offsetMin = Math.round(wp.cumulativeSeconds / 60);
      const endOffsetMin = Math.round(offsetMin + sliceMinutes);
      const endTimeIso = new Date(passageTime.getTime() + sliceMinutes * 60_000).toISOString();
      const fromKm = i === 0 ? 0 : (waypoints[i - 1]?.cumulativeKm ?? wp.cumulativeKm);
      const toKm = wp.cumulativeKm;

      const light = evaluateLighting(wp.lat, wp.lon, passageTime);
      if (light.condition === 'daylight') daylightMinutes += sliceMinutes;
      else if (light.condition === 'dark') {
        darkMinutes += sliceMinutes;
        if (darkStartOffset === null) {
          darkStartOffset = offsetMin;
          darkFromKm = fromKm;
          darkCoord = { lat: wp.lat, lon: wp.lon };
        }
        darkEndOffset = endOffsetMin;
        darkToKm = toKm;
      } else {
        twilightMinutes += sliceMinutes;
      }

      const segmentHazards: HazardEvent[] = [];
      const roadSample = roadSnapshot.evaluatePoint({ lat: wp.lat, lon: wp.lon }, passageTime, now);
      const wxSample = findNearestWeatherSample(weatherData.samplesByPoint[i] ?? [], passageTime);
      const cameras = roadSnapshot.getCamerasNear({ lat: wp.lat, lon: wp.lon });

      // 1. Road condition hazards (Digitraffic)
      if (
        roadSample.hasData &&
        (roadSample.condition === 'VERY_POOR' ||
          roadSample.condition === 'POOR' ||
          roadSample.slippery)
      ) {
        const isVeryPoor = roadSample.condition === 'VERY_POOR';
        const hazard: HazardEvent = {
          id: `road-${i}-${candidate.departure.getTime()}`,
          category: 'road',
          severity: isVeryPoor ? 'severe' : 'high',
          code: isVeryPoor ? 'ROAD_VERY_POOR' : 'ROAD_SLIPPERY',
          titleEn: isVeryPoor ? 'Extremely poor road conditions' : 'Slippery / poor road surface',
          titleFi: isVeryPoor ? 'Erittäin huono ajokeli' : 'Liukas tai huono tienpinta',
          detailEn:
            roadSample.summaryEn ??
            'Fintraffic road weather forecast indicates reduced friction and winter slipperiness.',
          detailFi:
            roadSample.summaryFi ??
            'Fintrafficin tiesääennuste varoittaa heikentyneestä pidosta ja liukkaudesta.',
          startTime: passageTime.toISOString(),
          endTime: endTimeIso,
          offsetStartMinutes: offsetMin,
          offsetEndMinutes: endOffsetMin,
          fromKm,
          toKm,
          locationLabel: roadSample.roadName ?? selectedRoute.summary,
          source: 'digitraffic',
          basePenalty: isVeryPoor ? 68 : 42,
          isIceSnowHazard: true,
          coordinates: { lat: wp.lat, lon: wp.lon },
          cameras,
        };
        segmentHazards.push(hazard);
        estimatedDelayMinutes += isVeryPoor ? 8 : 4;
      }

      // 2. Weather hazards (FMI)
      if (wxSample) {
        if (wxSample.precipitationType === 'freezing_rain') {
          segmentHazards.push({
            id: `wx-fzra-${i}-${candidate.departure.getTime()}`,
            category: 'weather',
            severity: 'severe',
            code: 'FREEZING_RAIN',
            titleEn: 'Freezing rain risk',
            titleFi: 'Jäätävän sateen vaara',
            detailEn: `Precipitation ${wxSample.precipitationMmPerHour.toFixed(1)} mm/h at ${wxSample.temperatureC.toFixed(1)} °C.`,
            detailFi: `Sademäärä ${wxSample.precipitationMmPerHour.toFixed(1)} mm/h, lämpötila ${wxSample.temperatureC.toFixed(1)} °C.`,
            startTime: passageTime.toISOString(),
            endTime: endTimeIso,
            offsetStartMinutes: offsetMin,
            offsetEndMinutes: endOffsetMin,
            fromKm,
            toKm,
            locationLabel: roadSample.roadName ?? selectedRoute.summary,
            source: 'fmi',
            basePenalty: 72,
            isIceSnowHazard: true,
            coordinates: { lat: wp.lat, lon: wp.lon },
            cameras,
          });
          estimatedDelayMinutes += 8;
        } else if (
          (wxSample.precipitationType === 'sleet' || wxSample.precipitationType === 'snow') &&
          wxSample.precipitationMmPerHour >= 1.5
        ) {
          const isSleet = wxSample.precipitationType === 'sleet';
          segmentHazards.push({
            id: `wx-snow-${i}-${candidate.departure.getTime()}`,
            category: 'weather',
            severity: 'high',
            code: isSleet ? 'HEAVY_SLEET' : 'HEAVY_SNOW',
            titleEn: isSleet ? 'Heavy sleet shower' : 'Heavy snowfall',
            titleFi: isSleet ? 'Voimakas räntäsade' : 'Runsasta lumisadetta',
            detailEn: `${wxSample.precipitationMmPerHour.toFixed(1)} mm/h at ${wxSample.temperatureC.toFixed(1)} °C, wind gusts ${wxSample.windGustMs.toFixed(0)} m/s.`,
            detailFi: `${wxSample.precipitationMmPerHour.toFixed(1)} mm/h, lämpötila ${wxSample.temperatureC.toFixed(1)} °C, puuskat ${wxSample.windGustMs.toFixed(0)} m/s.`,
            startTime: passageTime.toISOString(),
            endTime: endTimeIso,
            offsetStartMinutes: offsetMin,
            offsetEndMinutes: endOffsetMin,
            fromKm,
            toKm,
            locationLabel: roadSample.roadName ?? selectedRoute.summary,
            source: 'fmi',
            basePenalty: isSleet ? 46 : 38,
            isIceSnowHazard: true,
            coordinates: { lat: wp.lat, lon: wp.lon },
            cameras,
          });
          estimatedDelayMinutes += 5;
        } else if (wxSample.windGustMs >= 16) {
          segmentHazards.push({
            id: `wx-wind-${i}-${candidate.departure.getTime()}`,
            category: 'weather',
            severity: 'moderate',
            code: 'STRONG_GUSTS',
            titleEn: 'Strong crosswind gusts',
            titleFi: 'Voimakkaita tuulenpuuskia',
            detailEn: `Gusts up to ${wxSample.windGustMs.toFixed(0)} m/s may reduce stability and cause drifting snow.`,
            detailFi: `Puuskat jopa ${wxSample.windGustMs.toFixed(0)} m/s voivat heikentää ajovakautta ja kinostaa lunta.`,
            startTime: passageTime.toISOString(),
            endTime: endTimeIso,
            offsetStartMinutes: offsetMin,
            offsetEndMinutes: endOffsetMin,
            fromKm,
            toKm,
            locationLabel: roadSample.roadName ?? selectedRoute.summary,
            source: 'fmi',
            basePenalty: 22,
            coordinates: { lat: wp.lat, lon: wp.lon },
            cameras,
          });
        }
      }

      // 3. Active Traffic Disruptions (for near-term departures <= 6h ahead)
      const hoursUntilPassage = (passageTime.getTime() - now.getTime()) / 3_600_000;
      if (hoursUntilPassage <= 6) {
        const disruptions = roadSnapshot.getDisruptionsNear({ lat: wp.lat, lon: wp.lon });
        for (const item of disruptions) {
          if (seenDisruptionIds.has(item.id)) continue;
          seenDisruptionIds.add(item.id);
          segmentHazards.push({
            id: `traffic-${item.id}`,
            category: 'traffic',
            severity: item.severity,
            code: item.isMinorRoadwork ? 'ROADWORK' : 'TRAFFIC_DISRUPTION',
            titleEn: item.titleEn,
            titleFi: item.titleFi,
            detailEn: item.detailEn,
            detailFi: item.detailFi,
            startTime: passageTime.toISOString(),
            endTime: endTimeIso,
            offsetStartMinutes: offsetMin,
            offsetEndMinutes: endOffsetMin,
            fromKm,
            toKm,
            locationLabel: item.locationLabel,
            source: 'digitraffic',
            basePenalty: item.isMinorRoadwork ? 12 : 34,
            isMinorDisruption: item.isMinorRoadwork,
            coordinates: item.coordinates,
            cameras,
          });
        }
      }

      hazards.push(...segmentHazards);
      const segPenaltyInput =
        light.condition === 'dark'
          ? [
              ...segmentHazards,
              {
                id: `seg-dark-${i}`,
                category: 'lighting' as const,
                severity: 'moderate' as const,
                code: 'DARK',
                titleEn: 'Darkness',
                titleFi: 'Pimeä',
                detailEn: '',
                detailFi: '',
                startTime: passageTime.toISOString(),
                endTime: endTimeIso,
                offsetStartMinutes: offsetMin,
                offsetEndMinutes: endOffsetMin,
                fromKm,
                toKm,
                locationLabel: '',
                source: 'solar' as const,
                basePenalty: 16,
                isDarkHazard: true,
                coordinates: { lat: wp.lat, lon: wp.lon },
                cameras: [],
              },
            ]
          : segmentHazards;

      const segScore = scoreHazards(segPenaltyInput, request.toggles);
      segments.push({
        fromIndex: Math.max(0, i - 1),
        toIndex: i,
        fromKm,
        toKm,
        coordinates: wp.segmentCoordinates,
        score: segScore,
        tier: classifySafetyTier(segScore),
        lightCondition: light.condition,
        hasRoadConditionData: roadSample.hasData,
        dominantHazardCategory:
          segmentHazards[0]?.category ?? (light.condition === 'dark' ? 'lighting' : null),
      });
    }

    // Consolidate continuous darkness (after nautical dusk / elevation <= -12°) into one clean hazard
    if (darkStartOffset !== null && darkMinutes >= 10) {
      const darkStartTime = new Date(
        candidate.departure.getTime() + darkStartOffset * 60_000,
      ).toISOString();
      const darkEndTime = new Date(
        candidate.departure.getTime() + darkEndOffset * 60_000,
      ).toISOString();

      hazards.push({
        id: `light-dark-${candidate.departure.getTime()}`,
        category: 'lighting',
        severity: darkMinutes > 45 ? 'moderate' : 'low',
        code: 'NAUTICAL_DARKNESS',
        titleEn: 'Dark driving conditions (past nautical dusk)',
        titleFi: 'Pimeä ajo-olosuhde (nauttisen hämärän jälkeen)',
        detailEn: `Approximately ${Math.round(darkMinutes)} min of the drive occurs after nautical dusk (sun below -12°).`,
        detailFi: `Noin ${Math.round(darkMinutes)} min matkasta ajetaan nauttisen hämärän jälkeen (aurinko alle -12°).`,
        startTime: darkStartTime,
        endTime: darkEndTime,
        offsetStartMinutes: darkStartOffset,
        offsetEndMinutes: darkEndOffset,
        fromKm: darkFromKm,
        toKm: darkToKm,
        locationLabel: selectedRoute.summary,
        source: 'solar',
        basePenalty: Math.min(26, Math.max(12, Math.round(darkMinutes / 4))),
        isDarkHazard: true,
        coordinates: darkCoord,
        cameras: [],
      });
    }

    // Deduplicate adjacent identical road/weather hazards to keep the user's timeline crisp
    const compactedHazards = compactAdjacentHazards(hazards);
    const slotScore = scoreHazards(compactedHazards, request.toggles);
    const dominantLight: LightCondition =
      darkMinutes >= daylightMinutes && darkMinutes >= twilightMinutes
        ? 'dark'
        : daylightMinutes >= twilightMinutes
          ? 'daylight'
          : 'nautical_twilight';

    const hoursAhead = (candidate.departure.getTime() - now.getTime()) / 3_600_000;
    return {
      departureTime: candidate.departure.toISOString(),
      arrivalTime: new Date(
        candidate.arrival.getTime() + Math.min(35, estimatedDelayMinutes) * 60_000,
      ).toISOString(),
      score: slotScore,
      tier: classifySafetyTier(slotScore),
      dominantLight,
      darkMinutes: Math.round(darkMinutes),
      twilightMinutes: Math.round(twilightMinutes),
      daylightMinutes: Math.round(daylightMinutes),
      estimatedDelayMinutes: Math.min(35, Math.round(estimatedDelayMinutes)),
      roadForecastAvailable: hoursAhead <= 12 && coverage.coveragePct > 0,
      hazards: compactedHazards,
      segments,
    };
  });

  const roadDataIncomplete = coverage.coveragePct < ROAD_COVERAGE_COMPLETE_THRESHOLD_PCT;
  const notices: PlanTripResponse['notices'] = [];
  if (roadDataIncomplete) {
    notices.push({
      code: 'SMALL_ROAD_DATA_INCOMPLETE',
      messageEn: `Road condition telemetry covers ${coverage.coveragePct}% of this route because smaller roads are not monitored by Fintraffic.`,
      messageFi: `Tiesääennuste kattaa ${coverage.coveragePct} % tästä reitistä, koska pienemmät tiet eivät kuulu Fintrafficin seurantaan.`,
    });
  }

  return {
    apiVersion: 'v1',
    generatedAt: now.toISOString(),
    origin: request.origin,
    destination: request.destination,
    route: {
      distanceMeters: selectedRoute.distanceMeters,
      durationSeconds: selectedRoute.durationSeconds,
      summary: selectedRoute.summary,
      isMainRoadSubstitute: request.preferMainRoads,
      coordinates: selectedRoute.coordinates,
    },
    roadDataCoverage: {
      coveragePct: coverage.coveragePct,
      coveredWaypoints: coverage.coveredWaypoints,
      totalWaypoints: waypoints.length,
      incomplete: roadDataIncomplete,
      canOfferMainRoadSubstitute: roadDataIncomplete && !request.preferMainRoads,
      uncoveredRoadHint: roadDataIncomplete ? selectedRoute.summary : undefined,
    },
    horizonHours: request.horizonHours,
    earliestStartTime: request.earliestStartTime ?? null,
    latestArrivalTime: request.latestArrivalTime ?? null,
    prunedSlotCount: slotWindow.prunedCount,
    recommendedSlotIndex: pickRecommendedSlotIndex(slots),
    slots,
    notices,
  };
}

function compactAdjacentHazards(hazards: HazardEvent[]): HazardEvent[] {
  const result: HazardEvent[] = [];
  for (const hazard of hazards) {
    const prev = result[result.length - 1];
    if (
      prev &&
      prev.code === hazard.code &&
      prev.category === hazard.category &&
      hazard.offsetStartMinutes - prev.offsetEndMinutes <= 20
    ) {
      prev.endTime = hazard.endTime;
      prev.offsetEndMinutes = Math.max(prev.offsetEndMinutes, hazard.offsetEndMinutes);
      prev.toKm = Math.max(prev.toKm, hazard.toKm);
      prev.basePenalty = Math.max(prev.basePenalty, hazard.basePenalty);
      if (prev.cameras.length === 0 && hazard.cameras.length > 0) {
        prev.cameras = hazard.cameras;
      }
      continue;
    }
    result.push({ ...hazard });
  }
  return result.sort((a, b) => a.offsetStartMinutes - b.offsetStartMinutes);
}
