import {
  ActionIcon,
  Alert,
  AppShell,
  Badge,
  Box,
  Button,
  Card,
  Center,
  Collapse,
  Container,
  Divider,
  Grid,
  Group,
  Image,
  Loader,
  Modal,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  TextInput,
  Title,
  Tooltip,
  useMantineColorScheme,
} from '@mantine/core';
import {
  type CameraSnapshot,
  DEFAULT_USER_PREFERENCES,
  type FavoriteRoute,
  getTranslations,
  type HorizonHours,
  type Language,
  type NamedPlace,
  type PlanTripResponse,
  rescorePlanWithToggles,
  type SafetyToggles,
  type ThemePreference,
  type TimeOfDay,
  type UserPreferences,
} from '@when-should-i-travel/shared';
import {
  AlertTriangle,
  ArrowUpDown,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock,
  Navigation,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AddressAutocomplete } from './components/AddressAutocomplete.js';
import { DepartureTimeline } from './components/DepartureTimeline.js';
import { HazardList } from './components/HazardList.js';
import { HeaderBar } from './components/HeaderBar.js';
import { RouteMap } from './components/RouteMap.js';
import { ApiClient } from './services/api.js';
import {
  type AuthSession,
  clearStoredSession,
  createDemoSession,
  handleOAuthCallbackIfPresent,
  isGoogleIdpEnabled,
  isMockModeEnabled,
  loadStoredSession,
  startCognitoLogin,
} from './services/auth.js';
import { getTierMantineColor } from './theme/calciteTheme.js';

function formatTime(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'fi' ? 'fi-FI' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

function formatDayAndTime(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'fi' ? 'fi-FI' : 'en-GB', {
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

export function App() {
  const { setColorScheme } = useMantineColorScheme();

  const [session, setSession] = useState<AuthSession | null>(() => loadStoredSession());
  const [authError, setAuthError] = useState<string | null>(null);
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_USER_PREFERENCES);
  const [favorites, setFavorites] = useState<FavoriteRoute[]>([]);

  const [origin, setOrigin] = useState<NamedPlace | null>({
    label: 'Helsinki, Mannerheimintie 1',
    lat: 60.1699,
    lon: 24.9384,
  });
  const [destination, setDestination] = useState<NamedPlace | null>({
    label: 'Tampere, Hämeenkatu 10',
    lat: 61.4978,
    lon: 23.761,
  });

  const [rawPlan, setRawPlan] = useState<PlanTripResponse | null>(null);
  const [selectedSlotIndex, setSelectedSlotIndex] = useState<number>(0);
  const [showRouteDetails, setShowRouteDetails] = useState<boolean>(false);
  const [loadingPlan, setLoadingPlan] = useState<boolean>(false);
  const [loadingSubstitute, setLoadingSubstitute] = useState<boolean>(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [mapCameraModal, setMapCameraModal] = useState<CameraSnapshot | null>(null);

  const mockAllowed = isMockModeEnabled();
  const googleIdpEnabled = isGoogleIdpEnabled();
  const t = useMemo(() => getTranslations(prefs.language), [prefs.language]);
  const sessionRef = useRef<AuthSession | null>(session);
  sessionRef.current = session;
  const sessionExpiredMsgRef = useRef<string>(t.sessionExpiredError);
  sessionExpiredMsgRef.current = t.sessionExpiredError;

  const sessionKey = session ? `${session.isMock ? 'mock' : 'live'}:${session.email}` : '';
  const api = useMemo(() => {
    if (!sessionKey || !sessionRef.current) return null;
    return new ApiClient(sessionRef.current, {
      onSessionRefreshed: (updated) => {
        sessionRef.current = updated;
        setSession(updated);
      },
      onSessionExpired: () => {
        sessionRef.current = null;
        setSession(null);
        setRawPlan(null);
        setFavorites([]);
        setAuthError(sessionExpiredMsgRef.current);
      },
    });
  }, [sessionKey]);

  // Process Cognito OAuth callback on load
  useEffect(() => {
    handleOAuthCallbackIfPresent()
      .then(({ session: newSession, error }) => {
        if (newSession) {
          setAuthError(null);
          setSession(newSession);
        }
        if (error) setAuthError(error);
      })
      .catch(() => {
        setAuthError('Unable to complete sign-in callback.');
      });
  }, []);

  // Sync Mantine color scheme with user preference (auto / light / dark)
  useEffect(() => {
    setColorScheme(prefs.theme === 'system' ? 'auto' : prefs.theme);
  }, [prefs.theme, setColorScheme]);

  // Load persisted user preferences & favorite routes on sign-in
  useEffect(() => {
    if (!api) return;
    Promise.all([api.getPreferences(), api.listFavorites()])
      .then(([loadedPrefs, loadedFavs]) => {
        setPrefs(loadedPrefs);
        setFavorites(loadedFavs);
      })
      .catch(() => {
        // Unauthorized errors already clear session and redirect to login via onSessionExpired
      });
  }, [api]);

  const updatePreferences = useCallback(
    (updater: (prev: UserPreferences) => UserPreferences) => {
      setPrefs((prev) => {
        const next = updater(prev);
        if (api) {
          void api.savePreferences(next).catch(() => undefined);
        }
        return next;
      });
    },
    [api],
  );

  // Instant zero-API-call rescoring when user flips safety toggles
  const plan = useMemo(() => {
    if (!rawPlan) return null;
    return rescorePlanWithToggles(rawPlan, prefs.toggles);
  }, [rawPlan, prefs.toggles]);

  const runPlan = useCallback(
    async (preferMainRoads = false, customOrigin?: NamedPlace, customDest?: NamedPlace) => {
      const startPlace = customOrigin ?? origin;
      const endPlace = customDest ?? destination;
      if (!api || !startPlace || !endPlace) return;

      if (preferMainRoads) {
        setLoadingSubstitute(true);
      } else {
        setLoadingPlan(true);
      }
      setPlanError(null);

      try {
        const response = await api.planTrip({
          origin: startPlace,
          destination: endPlace,
          horizonHours: prefs.horizonHours,
          earliestStartTime: prefs.earliestStartTime,
          latestArrivalTime: prefs.latestArrivalTime,
          toggles: prefs.toggles,
          language: prefs.language,
          preferMainRoads,
        });
        setRawPlan(response);
        setSelectedSlotIndex(Math.max(0, response.recommendedSlotIndex));
        if (preferMainRoads) {
          setShowRouteDetails(true);
        }
      } catch (error) {
        setPlanError(error instanceof Error ? error.message : 'Unable to evaluate route.');
      } finally {
        setLoadingPlan(false);
        setLoadingSubstitute(false);
      }
    },
    [api, destination, origin, prefs],
  );

  const handleSaveFavorite = async () => {
    if (!api || !origin || !destination) return;
    const shortOrigin = origin.label.split(',')[0] ?? origin.label;
    const shortDest = destination.label.split(',')[0] ?? destination.label;
    try {
      const created = await api.createFavorite({
        name: `${shortOrigin} → ${shortDest}`,
        origin,
        destination,
      });
      setFavorites((prev) => [created, ...prev]);
    } catch {
      // Ignore duplicate / quota errors silently in UI
    }
  };

  const handleDeleteFavorite = async (id: string) => {
    if (!api) return;
    await api.deleteFavorite(id);
    setFavorites((prev) => prev.filter((item) => item.id !== id));
  };

  const handleSwap = () => {
    setOrigin(destination);
    setDestination(origin);
  };

  const handleSignOut = () => {
    clearStoredSession();
    setSession(null);
    setRawPlan(null);
  };

  if (!session) {
    return (
      <Center mih="100vh" p="md">
        <Card maw={420} w="100%" p="xl" shadow="sm">
          <Stack align="center" gap="md">
            <img src="/icon.svg" alt="" width={56} height={56} style={{ borderRadius: 14 }} />
            <div style={{ textAlign: 'center' }}>
              <Title order={2}>{t.appName}</Title>
              <Text size="sm" c="dimmed" mt={4}>
                {t.signInSubtitle}
              </Text>
            </div>

            {authError && (
              <Alert color="red" variant="light" w="100%">
                {authError}
              </Alert>
            )}

            {mockAllowed ? (
              <Button
                fullWidth
                size="md"
                color="calciteEmber"
                c="#1E2023"
                onClick={() => setSession(createDemoSession())}
              >
                {t.signInDemo}
              </Button>
            ) : (
              <Stack w="100%" gap="xs">
                {googleIdpEnabled && (
                  <Button
                    fullWidth
                    size="md"
                    color="calciteEmber"
                    c="#1E2023"
                    onClick={() => {
                      void startCognitoLogin({ provider: 'Google' }).catch((err: unknown) =>
                        setAuthError(err instanceof Error ? err.message : 'Sign-in failed'),
                      );
                    }}
                  >
                    {t.signInWithGoogle}
                  </Button>
                )}

                <Button
                  fullWidth
                  size={googleIdpEnabled ? 'sm' : 'md'}
                  variant={googleIdpEnabled ? 'light' : 'filled'}
                  color="calciteEmber"
                  c={googleIdpEnabled ? undefined : '#1E2023'}
                  onClick={() => {
                    void startCognitoLogin({ flow: 'login' }).catch((err: unknown) =>
                      setAuthError(err instanceof Error ? err.message : 'Sign-in failed'),
                    );
                  }}
                >
                  {t.signInWithEmail}
                </Button>

                <Button
                  fullWidth
                  variant="subtle"
                  size="sm"
                  onClick={() => {
                    void startCognitoLogin({ flow: 'signup' }).catch((err: unknown) =>
                      setAuthError(err instanceof Error ? err.message : 'Sign-up failed'),
                    );
                  }}
                >
                  {t.signUpWithEmail}
                </Button>
              </Stack>
            )}

            <SegmentedControl
              size="xs"
              value={prefs.language}
              onChange={(lang) => setPrefs((prev) => ({ ...prev, language: lang as Language }))}
              data={[
                { label: 'Suomi', value: 'fi' },
                { label: 'English', value: 'en' },
              ]}
            />

            <Text size="xs" c="dimmed" ta="center">
              {t.inviteOnlyNote}
            </Text>
          </Stack>
        </Card>
      </Center>
    );
  }

  const activeSlot = plan?.slots[selectedSlotIndex] ?? null;
  const recommendedSlot =
    plan && plan.recommendedSlotIndex >= 0 ? (plan.slots[plan.recommendedSlotIndex] ?? null) : null;
  const slotCameras = activeSlot
    ? activeSlot.hazards
        .flatMap((h) => h.cameras)
        .filter((c, i, arr) => arr.findIndex((x) => x.stationId === c.stationId) === i)
    : [];

  const tierLabel = (tier: string): string => {
    if (tier === 'good') return t.tierGood;
    if (tier === 'moderate') return t.tierModerate;
    if (tier === 'poor') return t.tierPoor;
    return t.tierSevere;
  };

  return (
    <AppShell header={{ height: 64 }} padding="md">
      <AppShell.Header>
        <HeaderBar
          t={t}
          language={prefs.language}
          theme={prefs.theme}
          userEmail={session.email}
          onLanguageChange={(language) => updatePreferences((p) => ({ ...p, language }))}
          onThemeChange={(theme: ThemePreference) => updatePreferences((p) => ({ ...p, theme }))}
          onSignOut={handleSignOut}
        />
      </AppShell.Header>

      <AppShell.Main className="safe-bottom">
        <Container size="xl" px={0}>
          <Grid gap="md">
            {/* Left Planner Sidebar (stacked top on iPhone, left column on iPad/MacBook) */}
            <Grid.Col span={{ base: 12, md: 5, lg: 4 }}>
              <Stack gap="md">
                <Card p="md">
                  <Stack gap="sm">
                    <AddressAutocomplete
                      label={t.originLabel}
                      placeholder={t.originPlaceholder}
                      value={origin}
                      language={prefs.language}
                      api={api as ApiClient}
                      allowCurrentLocation
                      currentLocationLabel={t.useCurrentLocation}
                      onSelect={setOrigin}
                    />

                    <Group justify="space-between" align="center">
                      <Button
                        size="xs"
                        variant="subtle"
                        leftSection={<ArrowUpDown size={14} />}
                        onClick={handleSwap}
                      >
                        {t.swapRoute}
                      </Button>
                      <Button
                        size="xs"
                        variant="subtle"
                        leftSection={<Bookmark size={14} />}
                        onClick={() => void handleSaveFavorite()}
                        disabled={!origin || !destination}
                      >
                        {t.saveFavorite}
                      </Button>
                    </Group>

                    <AddressAutocomplete
                      label={t.destinationLabel}
                      placeholder={t.destinationPlaceholder}
                      value={destination}
                      language={prefs.language}
                      api={api as ApiClient}
                      onSelect={setDestination}
                    />

                    <Divider />

                    <div>
                      <Text size="xs" fw={600} mb={4}>
                        {t.horizonLabel}
                      </Text>
                      <SegmentedControl
                        fullWidth
                        size="xs"
                        value={String(prefs.horizonHours)}
                        onChange={(val) =>
                          updatePreferences((p) => ({
                            ...p,
                            horizonHours: Number(val) as HorizonHours,
                          }))
                        }
                        data={[
                          { label: t.horizon12h, value: '12' },
                          { label: t.horizon24h, value: '24' },
                        ]}
                      />
                    </div>

                    {/* Practical earliest start & latest arrival bounds */}
                    <Group grow align="flex-end" gap="xs">
                      <TextInput
                        type="time"
                        size="xs"
                        label={t.earliestStartLabel}
                        leftSection={<Clock size={14} />}
                        value={prefs.earliestStartTime ?? ''}
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          updatePreferences((p) => ({
                            ...p,
                            earliestStartTime: (val || null) as TimeOfDay | null,
                          }));
                        }}
                      />
                      <TextInput
                        type="time"
                        size="xs"
                        label={t.latestArrivalLabel}
                        leftSection={<Clock size={14} />}
                        value={prefs.latestArrivalTime ?? ''}
                        onChange={(e) => {
                          const val = e.currentTarget.value;
                          updatePreferences((p) => ({
                            ...p,
                            latestArrivalTime: (val || null) as TimeOfDay | null,
                          }));
                        }}
                      />
                    </Group>

                    {(prefs.earliestStartTime || prefs.latestArrivalTime) && (
                      <Button
                        size="compact-xs"
                        variant="subtle"
                        color="gray"
                        onClick={() =>
                          updatePreferences((p) => ({
                            ...p,
                            earliestStartTime: null,
                            latestArrivalTime: null,
                          }))
                        }
                      >
                        {t.resetTimeBounds}
                      </Button>
                    )}

                    <Button
                      fullWidth
                      size="md"
                      color="calciteEmber"
                      c="#1E2023"
                      leftSection={<Navigation size={16} />}
                      loading={loadingPlan}
                      disabled={!origin || !destination}
                      onClick={() => void runPlan(false)}
                    >
                      {t.planButton}
                    </Button>
                  </Stack>
                </Card>

                {/* Safety Preference Toggles */}
                <Card p="md">
                  <Stack gap="xs">
                    <Text size="sm" fw={600}>
                      {t.togglesTitle}
                    </Text>
                    <Switch
                      size="sm"
                      label={t.toggleAvoidDark}
                      checked={prefs.toggles.avoidDark}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        updatePreferences((p) => ({
                          ...p,
                          toggles: { ...p.toggles, avoidDark: checked } satisfies SafetyToggles,
                        }));
                      }}
                    />
                    <Switch
                      size="sm"
                      label={t.toggleStrictIceSnow}
                      checked={prefs.toggles.strictIceSnow}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        updatePreferences((p) => ({
                          ...p,
                          toggles: { ...p.toggles, strictIceSnow: checked },
                        }));
                      }}
                    />
                    <Switch
                      size="sm"
                      label={t.toggleMinorDisruptions}
                      checked={prefs.toggles.includeMinorDisruptions}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        updatePreferences((p) => ({
                          ...p,
                          toggles: { ...p.toggles, includeMinorDisruptions: checked },
                        }));
                      }}
                    />
                  </Stack>
                </Card>

                {/* Favorite Routes */}
                <Card p="md">
                  <Stack gap="xs">
                    <Text size="sm" fw={600}>
                      {t.favoritesTitle}
                    </Text>
                    {favorites.length === 0 ? (
                      <Text size="xs" c="dimmed">
                        {t.noFavorites}
                      </Text>
                    ) : (
                      favorites.map((fav) => (
                        <Group key={fav.id} justify="space-between" wrap="nowrap" gap="xs">
                          <Button
                            variant="light"
                            color="gray"
                            size="xs"
                            fullWidth
                            justify="flex-start"
                            onClick={() => {
                              setOrigin(fav.origin);
                              setDestination(fav.destination);
                              void runPlan(false, fav.origin, fav.destination);
                            }}
                          >
                            {fav.name}
                          </Button>
                          <Tooltip label="Delete">
                            <ActionIcon
                              size="sm"
                              variant="subtle"
                              color="gray"
                              onClick={() => void handleDeleteFavorite(fav.id)}
                              aria-label={`Delete ${fav.name}`}
                            >
                              <Trash2 size={14} />
                            </ActionIcon>
                          </Tooltip>
                        </Group>
                      ))
                    )}
                  </Stack>
                </Card>
              </Stack>
            </Grid.Col>

            {/* Right Results Workspace */}
            <Grid.Col span={{ base: 12, md: 7, lg: 8 }}>
              <Stack gap="md">
                {planError && (
                  <Alert color="red" icon={<AlertTriangle size={18} />}>
                    {planError}
                  </Alert>
                )}

                {loadingPlan && (
                  <Card p="xl">
                    <Stack align="center" gap="sm">
                      <Loader color="calciteEmber" />
                      <Text size="sm" fw={500}>
                        {t.loadingPrompt}
                      </Text>
                    </Stack>
                  </Card>
                )}

                {!loadingPlan && !plan && (
                  <Card p="xl">
                    <Stack align="center" gap="sm" py="lg">
                      <img src="/icon.svg" alt="" width={48} height={48} />
                      <Title order={3} ta="center">
                        {t.appName}
                      </Title>
                      <Text size="sm" c="dimmed" ta="center" maw={440}>
                        {t.emptyStatePrompt}
                      </Text>
                    </Stack>
                  </Card>
                )}

                {!loadingPlan && plan && plan.slots.length === 0 && (
                  <Alert
                    color="calciteEmber"
                    icon={<Clock size={18} />}
                    title={t.noSlotsInWindowTitle}
                  >
                    <Stack gap="xs">
                      <Text size="sm">{t.noSlotsInWindowBody}</Text>
                      <Button
                        size="xs"
                        variant="light"
                        onClick={() => {
                          updatePreferences((p) => ({
                            ...p,
                            earliestStartTime: null,
                            latestArrivalTime: null,
                          }));
                        }}
                      >
                        {t.resetTimeBounds}
                      </Button>
                    </Stack>
                  </Alert>
                )}

                {!loadingPlan && plan && activeSlot && recommendedSlot && (
                  <>
                    {/* Hero Recommendation Card */}
                    <Card
                      p="md"
                      style={{
                        backgroundColor: 'var(--brand-soft-bg)',
                        borderColor: 'var(--brand-primary)',
                      }}
                    >
                      <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
                        <div>
                          <Text size="xs" fw={700} tt="uppercase" c="dimmed">
                            {selectedSlotIndex === plan.recommendedSlotIndex
                              ? t.bestDepartureLabel
                              : t.selectedDepartureLabel}
                          </Text>
                          <Title order={2} className="tabular-nums" mt={2}>
                            {t.leaveAt} {formatDayAndTime(activeSlot.departureTime, prefs.language)}{' '}
                            → {t.arriveBy} {formatTime(activeSlot.arrivalTime, prefs.language)}
                          </Title>
                          {activeSlot.estimatedDelayMinutes > 0 && (
                            <Text size="xs" c="dimmed" mt={4} className="tabular-nums">
                              {t.estimatedDelayLabel}: +{activeSlot.estimatedDelayMinutes} min
                            </Text>
                          )}
                        </div>

                        <Stack align="flex-end" gap={4}>
                          <Badge
                            size="lg"
                            color={getTierMantineColor(activeSlot.tier)}
                            variant="filled"
                            className="tabular-nums"
                          >
                            {activeSlot.score}/100 · {tierLabel(activeSlot.tier)}
                          </Badge>
                          <Button
                            size="xs"
                            variant="subtle"
                            rightSection={
                              showRouteDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />
                            }
                            onClick={() => setShowRouteDetails((prev) => !prev)}
                          >
                            {showRouteDetails ? t.hideRouteDetails : t.showRouteDetails}
                          </Button>
                        </Stack>
                      </Group>

                      {/* Immediate heads-up when smaller roads lack road-condition coverage */}
                      {plan.roadDataCoverage.incomplete && !showRouteDetails && (
                        <Alert
                          mt="sm"
                          p="xs"
                          color="calciteEmber"
                          variant="light"
                          icon={<AlertTriangle size={16} />}
                        >
                          <Group justify="space-between" align="center" wrap="wrap" gap="xs">
                            <Text size="xs">{t.missingRoadDataTitle}</Text>
                            <Button
                              size="compact-xs"
                              variant="light"
                              color="calciteEmber"
                              onClick={() => setShowRouteDetails(true)}
                            >
                              {t.showRouteDetails}
                            </Button>
                          </Group>
                        </Alert>
                      )}
                    </Card>

                    {/* 30-Minute Departure Timeline */}
                    <DepartureTimeline
                      t={t}
                      language={prefs.language}
                      slots={plan.slots}
                      recommendedIndex={plan.recommendedSlotIndex}
                      selectedIndex={selectedSlotIndex}
                      prunedSlotCount={plan.prunedSlotCount}
                      onSelectSlot={setSelectedSlotIndex}
                    />

                    {/* Interactive Route Map */}
                    <RouteMap
                      t={t}
                      plan={plan}
                      segments={activeSlot.segments}
                      cameras={slotCameras}
                      onSelectCamera={setMapCameraModal}
                    />

                    {/* Route Details & Chronological Hazard Schedule (incl. main-road substitute) */}
                    <Collapse expanded={showRouteDetails}>
                      {showRouteDetails && (
                        <HazardList
                          t={t}
                          language={prefs.language}
                          plan={plan}
                          slot={activeSlot}
                          loadingSubstitute={loadingSubstitute}
                          onFetchMainRoadSubstitute={() => void runPlan(true)}
                          onReturnToPrimaryRoute={() => void runPlan(false)}
                        />
                      )}
                    </Collapse>
                  </>
                )}

                {/* Attribution & Safety Disclaimer */}
                <Box pt="xs">
                  <Text size="xs" c="dimmed">
                    {t.disclaimer}
                  </Text>
                  <Text size="xs" c="dimmed" mt={4}>
                    {t.attribution}
                  </Text>
                </Box>
              </Stack>
            </Grid.Col>
          </Grid>
        </Container>

        <Modal
          opened={Boolean(mapCameraModal)}
          onClose={() => setMapCameraModal(null)}
          title={mapCameraModal?.stationName ?? t.cameraPreviewLabel}
          size="lg"
          centered
        >
          {mapCameraModal && (
            <Stack gap="xs">
              <Image
                src={mapCameraModal.imageUrl}
                alt={mapCameraModal.stationName}
                radius="md"
                fallbackSrc="/icon.svg"
              />
              <Text size="xs" c="dimmed">
                Fintraffic Digitraffic (CC BY 4.0)
              </Text>
            </Stack>
          )}
        </Modal>
      </AppShell.Main>
    </AppShell>
  );
}
