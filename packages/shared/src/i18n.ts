import type { Language } from './schemas.js';

export interface TranslationCatalog {
  appName: string;
  tagline: string;
  // Subtle playful winter copy (2–3 light touches, never on active warnings)
  emptyStatePrompt: string;
  loadingPrompt: string;
  allClearSummary: string;
  // Auth
  signInTitle: string;
  signInSubtitle: string;
  signInWithGoogle: string;
  signInWithEmail: string;
  signUpWithEmail: string;
  signInDemo: string;
  signOut: string;
  inviteOnlyNote: string;
  sessionExpiredError: string;
  // Planner form
  originLabel: string;
  originPlaceholder: string;
  destinationLabel: string;
  destinationPlaceholder: string;
  useCurrentLocation: string;
  swapRoute: string;
  planButton: string;
  horizonLabel: string;
  horizon12h: string;
  horizon24h: string;
  earliestStartLabel: string;
  latestArrivalLabel: string;
  resetTimeBounds: string;
  // Favorites
  favoritesTitle: string;
  saveFavorite: string;
  favoriteSaved: string;
  noFavorites: string;
  // Safety toggles
  togglesTitle: string;
  toggleAvoidDark: string;
  toggleStrictIceSnow: string;
  toggleMinorDisruptions: string;
  // Recommendation & Timeline
  bestDepartureLabel: string;
  selectedDepartureLabel: string;
  leaveAt: string;
  arriveBy: string;
  safetyScoreLabel: string;
  estimatedDelayLabel: string;
  timelineTitle: string;
  timelinePrunedNote: string;
  noSlotsInWindowTitle: string;
  noSlotsInWindowBody: string;
  // Tiers & Lighting
  tierGood: string;
  tierModerate: string;
  tierPoor: string;
  tierSevere: string;
  lightDaylight: string;
  lightCivilTwilight: string;
  lightNauticalTwilight: string;
  lightDark: string;
  // Route details & small-road substitute
  routeDetailsTitle: string;
  showRouteDetails: string;
  hideRouteDetails: string;
  missingRoadDataTitle: string;
  missingRoadDataBody: string;
  fetchMainRoadSubstitute: string;
  loadingMainRoadSubstitute: string;
  usingMainRoadSubstituteBadge: string;
  returnToPrimaryRoute: string;
  hazardsTitle: string;
  noHazardsForSlot: string;
  cameraPreviewLabel: string;
  cameraCapturedAt: string;
  // Map legend
  legendSolidLine: string;
  legendDashedLine: string;
  legendScoreLabel: string;
  fitRouteLabel: string;
  // Attribution & Disclaimer
  disclaimer: string;
  attribution: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
}

export const TRANSLATIONS: Record<Language, TranslationCatalog> = {
  en: {
    appName: 'When Should I Travel?',
    tagline: 'Safer Nordic road trips powered by FMI, Fintraffic & solar light',
    emptyStatePrompt: "Pick a route and let's shed some light on the best time to roll.",
    loadingPrompt: "Checking the road ahead so you don't slip up…",
    allClearSummary: 'Looking clear — smooth driving ahead, no skates required.',
    signInTitle: 'Welcome aboard',
    signInSubtitle: 'Invite-only access to keep winter forecasts fast and free.',
    signInWithGoogle: 'Continue with Google',
    signInWithEmail: 'Sign in with email',
    signUpWithEmail: 'First time? Create password (invited)',
    signInDemo: 'Continue in Local Winter Preview',
    signOut: 'Sign out',
    inviteOnlyNote:
      'Access requires an administrator invite. Contact the host if your email is not listed.',
    sessionExpiredError: 'Your session has expired. Please sign in again.',
    originLabel: 'Start address',
    originPlaceholder: 'e.g. Helsinki Central, Mannerheimintie 1',
    destinationLabel: 'Destination',
    destinationPlaceholder: 'e.g. Tampere, Hämeenkatu 10',
    useCurrentLocation: 'Use current location',
    swapRoute: 'Swap start & finish',
    planButton: 'Find safest departure',
    horizonLabel: 'Planning window',
    horizon12h: 'Next 12h',
    horizon24h: 'Next 24h',
    earliestStartLabel: 'Earliest start',
    latestArrivalLabel: 'Latest arrival',
    resetTimeBounds: 'Clear time limits',
    favoritesTitle: 'Favorite routes',
    saveFavorite: 'Save route',
    favoriteSaved: 'Saved',
    noFavorites: 'No saved routes yet',
    togglesTitle: 'Safety preferences',
    toggleAvoidDark: 'Avoid dark driving (after nautical dusk)',
    toggleStrictIceSnow: 'Extra cautious on ice & snow',
    toggleMinorDisruptions: 'Show minor roadworks',
    bestDepartureLabel: 'Recommended safest departure',
    selectedDepartureLabel: 'Selected departure slot',
    leaveAt: 'Leave',
    arriveBy: 'Arrive',
    safetyScoreLabel: 'Safety score',
    estimatedDelayLabel: 'Weather delay estimate',
    timelineTitle: 'Departure comparison (30-min intervals)',
    timelinePrunedNote: 'slots outside your start/arrival hours skipped',
    noSlotsInWindowTitle: 'No departures fit your time window',
    noSlotsInWindowBody:
      'Given the route duration, no departure fits between your earliest start and latest arrival times.',
    tierGood: 'Good',
    tierModerate: 'Moderate',
    tierPoor: 'Poor',
    tierSevere: 'Severe',
    lightDaylight: 'Daylight',
    lightCivilTwilight: 'Civil twilight',
    lightNauticalTwilight: 'Nautical twilight',
    lightDark: 'Dark (past nautical dusk)',
    routeDetailsTitle: 'Route details & expected issues',
    showRouteDetails: 'Inspect route details',
    hideRouteDetails: 'Hide route details',
    missingRoadDataTitle: 'Limited road condition data on smaller roads',
    missingRoadDataBody:
      'Parts of this route use smaller roads without Fintraffic road-weather coverage. Weather and lighting are still evaluated.',
    fetchMainRoadSubstitute: 'Fetch substitute route via main roads',
    loadingMainRoadSubstitute: 'Finding monitored main-road route…',
    usingMainRoadSubstituteBadge: 'Substitute main-road route',
    returnToPrimaryRoute: 'Back to primary route',
    hazardsTitle: 'When & where to expect issues',
    noHazardsForSlot: 'No major hazards detected for this departure slot.',
    cameraPreviewLabel: 'Road weather camera',
    cameraCapturedAt: 'Captured',
    legendSolidLine: 'Road condition data available',
    legendDashedLine: 'No road data (weather & light only)',
    legendScoreLabel: 'Segment safety',
    fitRouteLabel: 'Fit route to view',
    disclaimer:
      'Forecasts and safety scores are advisory only. Always adapt speed and driving to actual road conditions.',
    attribution:
      'Weather: Finnish Meteorological Institute (CC BY 4.0) · Road & Traffic: Fintraffic Digitraffic (CC BY 4.0) · Maps & Routing: Mapbox / OpenStreetMap',
    themeSystem: 'Auto',
    themeLight: 'Light',
    themeDark: 'Dark',
  },
  fi: {
    appName: 'Milloin liikkeelle',
    tagline: 'Turvallisempi ajoreitti Ilmatieteen laitoksen, Fintrafficin ja auringon valon avulla',
    emptyStatePrompt: 'Valitse reitti, niin valaistaan paras hetki lähteä liikkeelle.',
    loadingPrompt: 'Tarkistetaan keli, ettei matka mene liukkaasti metsään…',
    allClearSummary: 'Keli näyttää selkeältä — ei tarvitse luistella perille.',
    signInTitle: 'Tervetuloa kyytiin',
    signInSubtitle: 'Kutsuvarainen käyttö pitää keliennusteet nopeina ja kustannukset kurissa.',
    signInWithGoogle: 'Jatka Google-tilillä',
    signInWithEmail: 'Kirjaudu sähköpostilla',
    signUpWithEmail: 'Ensimmäistä kertaa? Luo salasana (kutsuttu)',
    signInDemo: 'Jatka paikallisessa talvitestitilassa',
    signOut: 'Kirjaudu ulos',
    inviteOnlyNote:
      'Kirjautuminen vaatii ylläpitäjän kutsun. Ota yhteyttä ylläpitäjään, jos sähköpostisi puuttuu listalta.',
    sessionExpiredError: 'Istuntosi on vanhentunut. Kirjaudu sisään uudelleen.',
    originLabel: 'Lähtöosoite',
    originPlaceholder: 'esim. Helsinki, Mannerheimintie 1',
    destinationLabel: 'Määränpää',
    destinationPlaceholder: 'esim. Tampere, Hämeenkatu 10',
    useCurrentLocation: 'Käytä nykyistä sijaintia',
    swapRoute: 'Vaihda lähtö ja määränpää',
    planButton: 'Etsi turvallisin lähtöaika',
    horizonLabel: 'Tarkastelujakso',
    horizon12h: 'Seuraavat 12 h',
    horizon24h: 'Seuraavat 24 h',
    earliestStartLabel: 'Aikaisin lähtö',
    latestArrivalLabel: 'Viimeisin perilläolo',
    resetTimeBounds: 'Poista aikarajat',
    favoritesTitle: 'Suosikkireitit',
    saveFavorite: 'Tallenna reitti',
    favoriteSaved: 'Tallennettu',
    noFavorites: 'Ei vielä tallennettuja reittejä',
    togglesTitle: 'Turvallisuusasetukset',
    toggleAvoidDark: 'Vältä pimeällä ajoa (nauttisen hämärän jälkeen)',
    toggleStrictIceSnow: 'Erityisen varovainen jäällä ja lumella',
    toggleMinorDisruptions: 'Näytä pienet tietyöt',
    bestDepartureLabel: 'Suositeltu turvallisin lähtöaika',
    selectedDepartureLabel: 'Valittu lähtöaika',
    leaveAt: 'Lähtö',
    arriveBy: 'Perillä',
    safetyScoreLabel: 'Turvallisuuspisteet',
    estimatedDelayLabel: 'Arvioitu keliviive',
    timelineTitle: 'Lähtöaikojen vertailu (30 min välein)',
    timelinePrunedNote: 'aikataulusi ulkopuolista lähtöä ohitettu',
    noSlotsInWindowTitle: 'Yksikään lähtöaika ei mahdu aikahaarukkaasi',
    noSlotsInWindowBody:
      'Reitin kesto huomioiden aikaisimman lähdön ja viimeisimmän perilläolon väliin ei jää sopivaa lähtöaikaa.',
    tierGood: 'Hyvä',
    tierModerate: 'Kohtalainen',
    tierPoor: 'Huono',
    tierSevere: 'Erittäin huono',
    lightDaylight: 'Päivänvalo',
    lightCivilTwilight: 'Porvarillinen hämärä',
    lightNauticalTwilight: 'Nauttinen hämärä',
    lightDark: 'Pimeä (nauttisen hämärän jälkeen)',
    routeDetailsTitle: 'Reitin tiedot ja odotetut häiriöt',
    showRouteDetails: 'Näytä reitin tiedot',
    hideRouteDetails: 'Piilota reitin tiedot',
    missingRoadDataTitle: 'Pienemmillä teillä puuttuu kelitietoa',
    missingRoadDataBody:
      'Osa reitistä kulkee pienempiä teitä, joilta puuttuu Fintrafficin tiesääennuste. Sää ja luonnonvalo on silti arvioitu.',
    fetchMainRoadSubstitute: 'Hae korvaava päätiereitti kelitiedoilla',
    loadingMainRoadSubstitute: 'Haetaan kelitietojen kattamaa päätiereittiä…',
    usingMainRoadSubstituteBadge: 'Korvaava päätiereitti',
    returnToPrimaryRoute: 'Takaisin ensisijaiseen reittiin',
    hazardsTitle: 'Milloin ja missä odottaa ongelmia',
    noHazardsForSlot: 'Tälle lähtöajalle ei havaittu merkittäviä riskejä.',
    cameraPreviewLabel: 'Kelikamera',
    cameraCapturedAt: 'Otettu',
    legendSolidLine: 'Tiesäädata saatavilla',
    legendDashedLine: 'Ei tiesäädataa (vain sää ja valo)',
    legendScoreLabel: 'Osuuden turvallisuus',
    fitRouteLabel: 'Sovita reitti näkymään',
    disclaimer:
      'Ennusteet ja turvallisuuspisteet ovat suuntaa-antavia. Sovita ajonopeus aina vallitsevaan keliin.',
    attribution:
      'Sää: Ilmatieteen laitos (CC BY 4.0) · Tie- ja liikennetiedot: Fintraffic Digitraffic (CC BY 4.0) · Kartat ja reititys: Mapbox / OpenStreetMap',
    themeSystem: 'Auto',
    themeLight: 'Vaalea',
    themeDark: 'Tumma',
  },
};

export function getTranslations(language: Language): TranslationCatalog {
  return TRANSLATIONS[language];
}
