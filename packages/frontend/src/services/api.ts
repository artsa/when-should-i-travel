import {
  type CreateFavoriteRouteInput,
  classifySafetyTier,
  DEFAULT_USER_PREFERENCES,
  type DepartureSlot,
  evaluateLighting,
  type FavoriteRoute,
  type GeocodeSuggestion,
  generateCandidateDepartureSlots,
  type HazardEvent,
  haversineKm,
  type Language,
  type LatLon,
  type PlanTripRequest,
  type PlanTripResponse,
  pickRecommendedSlotIndex,
  type RouteSegmentRisk,
  sampleRouteWaypoints,
  scoreHazards,
  type UserPreferences,
} from '@when-should-i-travel/shared';
import {
  type AuthSession,
  clearStoredSession,
  isMockModeEnabled,
  isSessionExpired,
  refreshAuthSession,
} from './auth.js';
import { getRuntimeConfig } from './runtimeConfig.js';

const MOCK_PLACES: GeocodeSuggestion[] = [
  {
    id: 'fi-helsinki',
    label: 'Helsinki, Mannerheimintie 1',
    secondaryLabel: '00100 Helsinki',
    coordinates: { lat: 60.1699, lon: 24.9384 },
    countryCode: 'FI',
  },
  {
    id: 'fi-tampere',
    label: 'Tampere, Hämeenkatu 10',
    secondaryLabel: '33100 Tampere',
    coordinates: { lat: 61.4978, lon: 23.761 },
    countryCode: 'FI',
  },
  {
    id: 'fi-turku',
    label: 'Turku, Kauppatori',
    secondaryLabel: '20100 Turku',
    coordinates: { lat: 60.4518, lon: 22.2666 },
    countryCode: 'FI',
  },
  {
    id: 'fi-jyvaskyla',
    label: 'Jyväskylä, Kauppakatu 20',
    secondaryLabel: '40100 Jyväskylä',
    coordinates: { lat: 62.2426, lon: 25.7473 },
    countryCode: 'FI',
  },
  {
    id: 'fi-oulu',
    label: 'Oulu, Rotuaari',
    secondaryLabel: '90100 Oulu',
    coordinates: { lat: 65.0121, lon: 25.4651 },
    countryCode: 'FI',
  },
  {
    id: 'fi-sysma-cottage',
    label: 'Sysmä, Pikkutie 14 (maaseututie)',
    secondaryLabel: '19700 Sysmä · Small-road telemetry demo',
    coordinates: { lat: 61.503, lon: 25.685 },
    countryCode: 'FI',
  },
];

const LOCAL_PREFS_KEY = 'wsit_mock_prefs_v1';
const LOCAL_FAVS_KEY = 'wsit_mock_favs_v1';

const DEFAULT_MOCK_FAVORITES: FavoriteRoute[] = [
  {
    id: 'fav-hel-tre',
    name: 'Helsinki → Tampere',
    origin: { label: 'Helsinki, Mannerheimintie 1', lat: 60.1699, lon: 24.9384 },
    destination: { label: 'Tampere, Hämeenkatu 10', lat: 61.4978, lon: 23.761 },
    createdAt: '2026-12-17T08:00:00Z',
    updatedAt: '2026-12-17T08:00:00Z',
  },
  {
    id: 'fav-hel-sysma',
    name: 'Mökki / Sysmä (pikkutie)',
    origin: { label: 'Helsinki, Mannerheimintie 1', lat: 60.1699, lon: 24.9384 },
    destination: { label: 'Sysmä, Pikkutie 14 (maaseututie)', lat: 61.503, lon: 25.685 },
    createdAt: '2026-12-17T08:00:00Z',
    updatedAt: '2026-12-17T08:00:00Z',
  },
];

function buildMockPlan(request: PlanTripRequest): PlanTripResponse {
  const now = new Date();
  const isRural =
    haversineKm(request.origin, { lat: 61.503, lon: 25.685 }) < 15 ||
    haversineKm(request.destination, { lat: 61.503, lon: 25.685 }) < 15;
  const usingSubstitute = Boolean(request.preferMainRoads);
  const straightKm = Math.max(15, haversineKm(request.origin, request.destination));
  const roadKm = straightKm * (usingSubstitute ? 1.24 : 1.15);
  const durationSeconds = Math.round((roadKm / (isRural && !usingSubstitute ? 72 : 88)) * 3600);

  const coords: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const curve = Math.sin(Math.PI * t) * (isRural && !usingSubstitute ? 0.16 : -0.06);
    coords.push([
      request.origin.lon + (request.destination.lon - request.origin.lon) * t + curve,
      request.origin.lat + (request.destination.lat - request.origin.lat) * t,
    ]);
  }

  const waypoints = sampleRouteWaypoints(coords, durationSeconds);
  const slotWindow = generateCandidateDepartureSlots({
    now,
    durationSeconds,
    horizonHours: request.horizonHours,
    earliestStartTime: request.earliestStartTime ?? null,
    latestArrivalTime: request.latestArrivalTime ?? null,
  });

  const roadDataIncomplete = isRural && !usingSubstitute;
  const coveragePct = roadDataIncomplete ? 42 : 100;
  const routeSummary =
    isRural && !usingSubstitute
      ? 'Seututie 314 / Pikkutie'
      : isRural && usingSubstitute
        ? 'VT 4 / E75 & KT 59 (Päätie)'
        : 'VT 3 / E12';

  const mid = waypoints[Math.floor(waypoints.length / 2)] ?? waypoints[0];
  const cameraCoord = mid ? { lat: mid.lat, lon: mid.lon } : { lat: 60.98, lon: 24.46 };

  const slots: DepartureSlot[] = slotWindow.candidates.map((candidate) => {
    const hazards: HazardEvent[] = [];
    const segments: RouteSegmentRisk[] = [];
    let darkMin = 0;
    let twilightMin = 0;
    let daylightMin = 0;
    const sliceMin = durationSeconds / 60 / Math.max(1, waypoints.length);

    const depHelsinkiHour = (candidate.departure.getUTCHours() + 2) % 24;
    const isAfternoonSleet = depHelsinkiHour >= 14 && depHelsinkiHour <= 18;
    const isMorningLightSnow = depHelsinkiHour >= 7 && depHelsinkiHour <= 8;

    let darkStart: number | null = null;
    let darkEnd = 0;

    for (let i = 0; i < waypoints.length; i++) {
      const wp = waypoints[i];
      if (!wp) continue;
      const passage = new Date(candidate.departure.getTime() + wp.cumulativeSeconds * 1000);
      const light = evaluateLighting(wp.lat, wp.lon, passage);
      const offsetMin = Math.round(wp.cumulativeSeconds / 60);
      if (light.condition === 'daylight') daylightMin += sliceMin;
      else if (light.condition === 'dark') {
        darkMin += sliceMin;
        if (darkStart === null) darkStart = offsetMin;
        darkEnd = Math.round(offsetMin + sliceMin);
      } else {
        twilightMin += sliceMin;
      }

      const hasRoadData = !roadDataIncomplete || i < Math.floor(waypoints.length * 0.42);
      const segPenalty =
        (isAfternoonSleet && i >= 2 ? 46 : 0) +
        (isMorningLightSnow && i >= 3 ? 20 : 0) +
        (light.condition === 'dark' ? (request.toggles.avoidDark ? 28 : 14) : 0);
      const segScore = Math.max(15, 100 - segPenalty);

      segments.push({
        fromIndex: Math.max(0, i - 1),
        toIndex: i,
        fromKm: i === 0 ? 0 : (waypoints[i - 1]?.cumulativeKm ?? wp.cumulativeKm),
        toKm: wp.cumulativeKm,
        coordinates: wp.segmentCoordinates,
        score: segScore,
        tier: classifySafetyTier(segScore),
        lightCondition: light.condition,
        hasRoadConditionData: hasRoadData,
        dominantHazardCategory: isAfternoonSleet
          ? 'road'
          : light.condition === 'dark'
            ? 'lighting'
            : null,
      });
    }

    if (isAfternoonSleet) {
      hazards.push({
        id: `mock-sleet-${candidate.departure.getTime()}`,
        category: 'weather',
        severity: 'high',
        code: 'HEAVY_SLEET',
        titleEn: 'Heavy sleet & slush along highway',
        titleFi: 'Voimakas räntäsade ja sohjoa tiellä',
        detailEn: 'FMI forecasts 3.2 mm/h sleet at -0.8 °C with gusts up to 17 m/s.',
        detailFi: 'Ilmatieteen laitos ennustaa 3,2 mm/h räntäsadetta (-0,8 °C), puuskat 17 m/s.',
        startTime: new Date(candidate.departure.getTime() + 25 * 60_000).toISOString(),
        endTime: new Date(candidate.departure.getTime() + 75 * 60_000).toISOString(),
        offsetStartMinutes: 25,
        offsetEndMinutes: 75,
        fromKm: Math.round(roadKm * 0.25),
        toKm: Math.round(roadKm * 0.72),
        locationLabel: routeSummary,
        source: 'fmi',
        basePenalty: 44,
        isIceSnowHazard: true,
        coordinates: cameraCoord,
        cameras: [
          {
            stationId: 'C04507',
            stationName: 'VT 3 Hämeenlinna / Linnatuuli',
            imageUrl: 'https://weathercam.digitraffic.fi/C0450701.jpg',
            capturedAt: now.toISOString(),
            distanceKm: 1.4,
            coordinates: cameraCoord,
          },
        ],
      });
      hazards.push({
        id: `mock-road-${candidate.departure.getTime()}`,
        category: 'road',
        severity: 'high',
        code: 'ROAD_SLIPPERY',
        titleEn: 'Slippery road surface forecast',
        titleFi: 'Liukas tienpinta ennustettu',
        detailEn:
          'Fintraffic road weather stations show road surface temperature -1.2 °C with wet slush.',
        detailFi: 'Fintrafficin tiesääasema: tienpinta -1,2 °C, märkää sohjoa ajoradalla.',
        startTime: new Date(candidate.departure.getTime() + 30 * 60_000).toISOString(),
        endTime: new Date(candidate.departure.getTime() + 85 * 60_000).toISOString(),
        offsetStartMinutes: 30,
        offsetEndMinutes: 85,
        fromKm: Math.round(roadKm * 0.3),
        toKm: Math.round(roadKm * 0.8),
        locationLabel: routeSummary,
        source: 'digitraffic',
        basePenalty: 40,
        isIceSnowHazard: true,
        coordinates: cameraCoord,
        cameras: [
          {
            stationId: 'C04507',
            stationName: 'VT 3 Hämeenlinna / Linnatuuli',
            imageUrl: 'https://weathercam.digitraffic.fi/C0450701.jpg',
            capturedAt: now.toISOString(),
            distanceKm: 1.4,
            coordinates: cameraCoord,
          },
        ],
      });
    } else if (isMorningLightSnow) {
      hazards.push({
        id: `mock-lightsnow-${candidate.departure.getTime()}`,
        category: 'weather',
        severity: 'moderate',
        code: 'LIGHT_SNOW',
        titleEn: 'Light snow flurries & frosty bridges',
        titleFi: 'Heikkoa lumisadetta ja kuuraisia siltoja',
        detailEn: 'Light snow (0.8 mm/h) at -2.1 °C; watch bridges and shaded forest stretches.',
        detailFi: 'Heikkoa lumisadetta (0,8 mm/h, -2,1 °C); varo siltoja ja metsäosuuksia.',
        startTime: new Date(candidate.departure.getTime() + 20 * 60_000).toISOString(),
        endTime: new Date(candidate.departure.getTime() + 55 * 60_000).toISOString(),
        offsetStartMinutes: 20,
        offsetEndMinutes: 55,
        fromKm: Math.round(roadKm * 0.2),
        toKm: Math.round(roadKm * 0.55),
        locationLabel: routeSummary,
        source: 'fmi',
        basePenalty: 18,
        isIceSnowHazard: true,
        coordinates: cameraCoord,
        cameras: [],
      });
    }

    if (darkStart !== null && darkMin >= 10) {
      hazards.push({
        id: `mock-dark-${candidate.departure.getTime()}`,
        category: 'lighting',
        severity: darkMin > 45 ? 'moderate' : 'low',
        code: 'NAUTICAL_DARKNESS',
        titleEn: 'Dark driving conditions (past nautical dusk)',
        titleFi: 'Pimeä ajo-olosuhde (nauttisen hämärän jälkeen)',
        detailEn: `About ${Math.round(darkMin)} min of the trip is driven after nautical dusk (sun below -12°).`,
        detailFi: `Noin ${Math.round(darkMin)} min matkasta ajetaan nauttisen hämärän jälkeen (aurinko alle -12°).`,
        startTime: new Date(candidate.departure.getTime() + darkStart * 60_000).toISOString(),
        endTime: new Date(candidate.departure.getTime() + darkEnd * 60_000).toISOString(),
        offsetStartMinutes: darkStart,
        offsetEndMinutes: darkEnd,
        fromKm: 0,
        toKm: Math.round(roadKm),
        locationLabel: routeSummary,
        source: 'solar',
        basePenalty: Math.min(24, Math.max(12, Math.round(darkMin / 4))),
        isDarkHazard: true,
        coordinates: cameraCoord,
        cameras: [],
      });
    }

    const score = scoreHazards(hazards, request.toggles);
    const delay = isAfternoonSleet ? 15 : isMorningLightSnow ? 5 : 0;
    return {
      departureTime: candidate.departure.toISOString(),
      arrivalTime: new Date(candidate.arrival.getTime() + delay * 60_000).toISOString(),
      score,
      tier: classifySafetyTier(score),
      dominantLight:
        darkMin >= daylightMin && darkMin >= twilightMin
          ? 'dark'
          : daylightMin >= twilightMin
            ? 'daylight'
            : 'nautical_twilight',
      darkMinutes: Math.round(darkMin),
      twilightMinutes: Math.round(twilightMin),
      daylightMinutes: Math.round(daylightMin),
      estimatedDelayMinutes: delay,
      roadForecastAvailable: !roadDataIncomplete,
      hazards,
      segments,
    };
  });

  return {
    apiVersion: 'v1',
    generatedAt: now.toISOString(),
    origin: request.origin,
    destination: request.destination,
    route: {
      distanceMeters: Math.round(roadKm * 1000),
      durationSeconds,
      summary: routeSummary,
      isMainRoadSubstitute: usingSubstitute,
      coordinates: coords,
    },
    roadDataCoverage: {
      coveragePct,
      coveredWaypoints: Math.round((waypoints.length * coveragePct) / 100),
      totalWaypoints: waypoints.length,
      incomplete: roadDataIncomplete,
      canOfferMainRoadSubstitute: roadDataIncomplete,
      uncoveredRoadHint: roadDataIncomplete ? routeSummary : undefined,
    },
    horizonHours: request.horizonHours,
    earliestStartTime: request.earliestStartTime ?? null,
    latestArrivalTime: request.latestArrivalTime ?? null,
    prunedSlotCount: slotWindow.prunedCount,
    recommendedSlotIndex: pickRecommendedSlotIndex(slots),
    slots,
    notices: roadDataIncomplete
      ? [
          {
            code: 'SMALL_ROAD_DATA_INCOMPLETE',
            messageEn: `Road condition telemetry covers ${coveragePct}% of this route because smaller roads are not monitored by Fintraffic.`,
            messageFi: `Tiesääennuste kattaa ${coveragePct} % tästä reitistä, koska pienemmät tiet eivät kuulu Fintrafficin seurantaan.`,
          },
        ]
      : [],
  };
}

class UnauthorizedError extends Error {
  constructor(message = 'Session expired. Please sign in again.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export interface ApiClientCallbacks {
  onSessionRefreshed?: (session: AuthSession) => void;
  onSessionExpired?: () => void;
}

export class ApiClient {
  private session: AuthSession;
  private readonly callbacks: ApiClientCallbacks;

  constructor(session: AuthSession, callbacks: ApiClientCallbacks = {}) {
    this.session = session;
    this.callbacks = callbacks;
  }

  private get useMock(): boolean {
    return this.session.isMock || isMockModeEnabled();
  }

  private expireSession(): never {
    clearStoredSession();
    this.callbacks.onSessionExpired?.();
    throw new UnauthorizedError();
  }

  private async tryRefresh(): Promise<boolean> {
    const refreshed = await refreshAuthSession(this.session);
    if (!refreshed) return false;
    this.session = refreshed;
    this.callbacks.onSessionRefreshed?.(refreshed);
    return true;
  }

  private async request<T>(path: string, init?: RequestInit, allowRetry = true): Promise<T> {
    if (!this.session.isMock && isSessionExpired(this.session)) {
      const refreshed = await this.tryRefresh();
      if (!refreshed) {
        this.expireSession();
      }
    }

    const res = await fetch(`${getRuntimeConfig().apiBaseUrl}${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.session.accessToken}`,
        ...init?.headers,
      },
    });

    if (res.status === 401) {
      if (allowRetry && !this.session.isMock && (await this.tryRefresh())) {
        return this.request<T>(path, init, false);
      }
      this.expireSession();
    }

    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        error?: string;
        code?: string;
      };
      if (res.status === 403 && payload.code === 'USER_DISABLED') {
        this.expireSession();
      }
      throw new Error(payload.message ?? payload.error ?? `API request failed (${res.status})`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  async autocomplete(query: string, language: Language): Promise<GeocodeSuggestion[]> {
    if (this.useMock) {
      const q = query.trim().toLowerCase();
      if (!q) return MOCK_PLACES;
      return MOCK_PLACES.filter(
        (p) =>
          p.label.toLowerCase().includes(q) ||
          (p.secondaryLabel?.toLowerCase().includes(q) ?? false),
      );
    }
    const params = new URLSearchParams({ q: query, lang: language });
    const data = await this.request<{ suggestions: GeocodeSuggestion[] }>(
      `/geocode?${params.toString()}`,
    );
    return data.suggestions;
  }

  async reverseGeocode(coords: LatLon, language: Language): Promise<GeocodeSuggestion | null> {
    if (this.useMock) {
      return MOCK_PLACES[0] ?? null;
    }
    const params = new URLSearchParams({
      lat: String(coords.lat),
      lon: String(coords.lon),
      lang: language,
    });
    const data = await this.request<{ result: GeocodeSuggestion | null }>(
      `/geocode/reverse?${params.toString()}`,
    );
    return data.result;
  }

  async planTrip(input: PlanTripRequest): Promise<PlanTripResponse> {
    if (this.useMock) {
      return buildMockPlan(input);
    }
    return this.request<PlanTripResponse>('/plan', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  async getPreferences(): Promise<UserPreferences> {
    if (this.useMock) {
      try {
        const raw = localStorage.getItem(LOCAL_PREFS_KEY);
        return raw ? (JSON.parse(raw) as UserPreferences) : DEFAULT_USER_PREFERENCES;
      } catch {
        return DEFAULT_USER_PREFERENCES;
      }
    }
    const data = await this.request<{ preferences: UserPreferences }>('/user/preferences');
    return data.preferences;
  }

  async savePreferences(prefs: UserPreferences): Promise<UserPreferences> {
    if (this.useMock) {
      localStorage.setItem(LOCAL_PREFS_KEY, JSON.stringify(prefs));
      return prefs;
    }
    const data = await this.request<{ preferences: UserPreferences }>('/user/preferences', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    });
    return data.preferences;
  }

  async listFavorites(): Promise<FavoriteRoute[]> {
    if (this.useMock) {
      try {
        const raw = localStorage.getItem(LOCAL_FAVS_KEY);
        return raw ? (JSON.parse(raw) as FavoriteRoute[]) : DEFAULT_MOCK_FAVORITES;
      } catch {
        return DEFAULT_MOCK_FAVORITES;
      }
    }
    const data = await this.request<{ favorites: FavoriteRoute[] }>('/user/favorites');
    return data.favorites;
  }

  async createFavorite(input: CreateFavoriteRouteInput): Promise<FavoriteRoute> {
    if (this.useMock) {
      const existing = await this.listFavorites();
      const created: FavoriteRoute = {
        id: `fav-${Date.now()}`,
        name: input.name,
        origin: input.origin,
        destination: input.destination,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(LOCAL_FAVS_KEY, JSON.stringify([created, ...existing]));
      return created;
    }
    const data = await this.request<{ favorite: FavoriteRoute }>('/user/favorites', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data.favorite;
  }

  async deleteFavorite(id: string): Promise<void> {
    if (this.useMock) {
      const existing = await this.listFavorites();
      localStorage.setItem(
        LOCAL_FAVS_KEY,
        JSON.stringify(existing.filter((item) => item.id !== id)),
      );
      return;
    }
    await this.request<void>(`/user/favorites/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }
}
