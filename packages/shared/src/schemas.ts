import { z } from 'zod';

export const LatLonSchema = z.object({
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
export type LatLon = z.infer<typeof LatLonSchema>;

export const TimeOfDaySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must use HH:MM (24-hour) format');
export type TimeOfDay = z.infer<typeof TimeOfDaySchema>;

export const LanguageSchema = z.enum(['en', 'fi']);
export type Language = z.infer<typeof LanguageSchema>;

export const ThemePreferenceSchema = z.enum(['system', 'light', 'dark']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;

export const HorizonHoursSchema = z.union([z.literal(12), z.literal(24)]);
export type HorizonHours = z.infer<typeof HorizonHoursSchema>;

export const SafetyTogglesSchema = z.object({
  avoidDark: z.boolean(),
  strictIceSnow: z.boolean(),
  includeMinorDisruptions: z.boolean(),
});
export type SafetyToggles = z.infer<typeof SafetyTogglesSchema>;

export const DEFAULT_SAFETY_TOGGLES: SafetyToggles = {
  avoidDark: false,
  strictIceSnow: false,
  includeMinorDisruptions: true,
};

export const UserPreferencesSchema = z.object({
  language: LanguageSchema,
  theme: ThemePreferenceSchema,
  horizonHours: HorizonHoursSchema,
  earliestStartTime: TimeOfDaySchema.nullable(),
  latestArrivalTime: TimeOfDaySchema.nullable(),
  toggles: SafetyTogglesSchema,
});
export type UserPreferences = z.infer<typeof UserPreferencesSchema>;

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  language: 'fi',
  theme: 'system',
  horizonHours: 24,
  earliestStartTime: '07:00',
  latestArrivalTime: '23:00',
  toggles: DEFAULT_SAFETY_TOGGLES,
};

export const NamedPlaceSchema = z.object({
  label: z.string().min(1).max(200),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
});
export type NamedPlace = z.infer<typeof NamedPlaceSchema>;

export const FavoriteRouteSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(80),
  origin: NamedPlaceSchema,
  destination: NamedPlaceSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FavoriteRoute = z.infer<typeof FavoriteRouteSchema>;

export const CreateFavoriteRouteSchema = z.object({
  name: z.string().trim().min(1).max(80),
  origin: NamedPlaceSchema,
  destination: NamedPlaceSchema,
});
export type CreateFavoriteRouteInput = z.infer<typeof CreateFavoriteRouteSchema>;

export const GeocodeSuggestionSchema = z.object({
  id: z.string(),
  label: z.string(),
  secondaryLabel: z.string().optional(),
  coordinates: LatLonSchema,
  countryCode: z.string(),
});
export type GeocodeSuggestion = z.infer<typeof GeocodeSuggestionSchema>;

export const LightConditionSchema = z.enum([
  'daylight',
  'civil_twilight',
  'nautical_twilight',
  'dark',
]);
export type LightCondition = z.infer<typeof LightConditionSchema>;

export const RoadConditionClassSchema = z.enum(['NORMAL', 'POOR', 'VERY_POOR', 'UNKNOWN']);
export type RoadConditionClass = z.infer<typeof RoadConditionClassSchema>;

export const HazardCategorySchema = z.enum(['weather', 'road', 'traffic', 'lighting']);
export type HazardCategory = z.infer<typeof HazardCategorySchema>;

export const HazardSeveritySchema = z.enum(['low', 'moderate', 'high', 'severe']);
export type HazardSeverity = z.infer<typeof HazardSeveritySchema>;

export const SafetyTierSchema = z.enum(['good', 'moderate', 'poor', 'severe']);
export type SafetyTier = z.infer<typeof SafetyTierSchema>;

export const CameraSnapshotSchema = z.object({
  stationId: z.string(),
  stationName: z.string(),
  imageUrl: z.string().url(),
  capturedAt: z.string(),
  distanceKm: z.number(),
  coordinates: LatLonSchema,
});
export type CameraSnapshot = z.infer<typeof CameraSnapshotSchema>;

export const HazardEventSchema = z.object({
  id: z.string(),
  category: HazardCategorySchema,
  severity: HazardSeveritySchema,
  code: z.string(),
  titleEn: z.string(),
  titleFi: z.string(),
  detailEn: z.string(),
  detailFi: z.string(),
  startTime: z.string(),
  endTime: z.string(),
  offsetStartMinutes: z.number(),
  offsetEndMinutes: z.number(),
  fromKm: z.number(),
  toKm: z.number(),
  locationLabel: z.string(),
  source: z.enum(['fmi', 'digitraffic', 'solar']),
  basePenalty: z.number().min(0).max(100),
  isDarkHazard: z.boolean().optional(),
  isIceSnowHazard: z.boolean().optional(),
  isMinorDisruption: z.boolean().optional(),
  coordinates: LatLonSchema,
  cameras: z.array(CameraSnapshotSchema),
});
export type HazardEvent = z.infer<typeof HazardEventSchema>;

export const RouteSegmentRiskSchema = z.object({
  fromIndex: z.number().int().min(0),
  toIndex: z.number().int().min(0),
  fromKm: z.number(),
  toKm: z.number(),
  coordinates: z.array(z.tuple([z.number(), z.number()])),
  score: z.number().min(0).max(100),
  tier: SafetyTierSchema,
  lightCondition: LightConditionSchema,
  hasRoadConditionData: z.boolean(),
  dominantHazardCategory: HazardCategorySchema.nullable(),
});
export type RouteSegmentRisk = z.infer<typeof RouteSegmentRiskSchema>;

export const DepartureSlotSchema = z.object({
  departureTime: z.string(),
  arrivalTime: z.string(),
  score: z.number().min(0).max(100),
  tier: SafetyTierSchema,
  dominantLight: LightConditionSchema,
  darkMinutes: z.number().min(0),
  twilightMinutes: z.number().min(0),
  daylightMinutes: z.number().min(0),
  estimatedDelayMinutes: z.number().min(0),
  roadForecastAvailable: z.boolean(),
  hazards: z.array(HazardEventSchema),
  segments: z.array(RouteSegmentRiskSchema),
});
export type DepartureSlot = z.infer<typeof DepartureSlotSchema>;

export const RoadDataCoverageSchema = z.object({
  coveragePct: z.number().min(0).max(100),
  coveredWaypoints: z.number().int().min(0),
  totalWaypoints: z.number().int().min(0),
  incomplete: z.boolean(),
  canOfferMainRoadSubstitute: z.boolean(),
  uncoveredRoadHint: z.string().optional(),
});
export type RoadDataCoverage = z.infer<typeof RoadDataCoverageSchema>;

export const PlanTripRequestSchema = z.object({
  origin: NamedPlaceSchema,
  destination: NamedPlaceSchema,
  horizonHours: HorizonHoursSchema.default(24),
  earliestStartTime: TimeOfDaySchema.nullable().optional(),
  latestArrivalTime: TimeOfDaySchema.nullable().optional(),
  toggles: SafetyTogglesSchema.default(DEFAULT_SAFETY_TOGGLES),
  language: LanguageSchema.default('fi'),
  preferMainRoads: z.boolean().default(false),
});
export type PlanTripRequest = z.infer<typeof PlanTripRequestSchema>;

export const PlanTripResponseSchema = z.object({
  apiVersion: z.literal('v1'),
  generatedAt: z.string(),
  origin: NamedPlaceSchema,
  destination: NamedPlaceSchema,
  route: z.object({
    distanceMeters: z.number(),
    durationSeconds: z.number(),
    summary: z.string(),
    isMainRoadSubstitute: z.boolean(),
    coordinates: z.array(z.tuple([z.number(), z.number()])),
  }),
  roadDataCoverage: RoadDataCoverageSchema,
  horizonHours: HorizonHoursSchema,
  earliestStartTime: TimeOfDaySchema.nullable(),
  latestArrivalTime: TimeOfDaySchema.nullable(),
  prunedSlotCount: z.number().int().min(0),
  recommendedSlotIndex: z.number().int().min(-1),
  slots: z.array(DepartureSlotSchema),
  notices: z.array(
    z.object({
      code: z.string(),
      messageEn: z.string(),
      messageFi: z.string(),
    }),
  ),
});
export type PlanTripResponse = z.infer<typeof PlanTripResponseSchema>;
