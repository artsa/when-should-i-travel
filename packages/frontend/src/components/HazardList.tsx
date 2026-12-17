import {
  Alert,
  Badge,
  Button,
  Card,
  Group,
  Image,
  Modal,
  Stack,
  Text,
  ThemeIcon,
} from '@mantine/core';
import type {
  CameraSnapshot,
  DepartureSlot,
  HazardEvent,
  Language,
  PlanTripResponse,
  TranslationCatalog,
} from '@when-should-i-travel/shared';
import {
  AlertTriangle,
  Camera,
  CloudSnow,
  Construction,
  Moon,
  Route,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';

interface HazardListProps {
  t: TranslationCatalog;
  language: Language;
  plan: PlanTripResponse;
  slot: DepartureSlot;
  loadingSubstitute: boolean;
  onFetchMainRoadSubstitute: () => void;
  onReturnToPrimaryRoute: () => void;
}

function formatTime(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'fi' ? 'fi-FI' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

function HazardIcon({ category }: { category: HazardEvent['category'] }) {
  switch (category) {
    case 'weather':
      return <CloudSnow size={16} />;
    case 'road':
      return <AlertTriangle size={16} />;
    case 'traffic':
      return <Construction size={16} />;
    case 'lighting':
      return <Moon size={16} />;
  }
}

export function HazardList({
  t,
  language,
  plan,
  slot,
  loadingSubstitute,
  onFetchMainRoadSubstitute,
  onReturnToPrimaryRoute,
}: HazardListProps) {
  const [activeCamera, setActiveCamera] = useState<CameraSnapshot | null>(null);

  return (
    <Stack gap="sm">
      {/* Missing road-condition telemetry alert for smaller roads + substitute main-road CTA */}
      {plan.roadDataCoverage.incomplete && (
        <Alert
          color="calciteEmber"
          variant="light"
          icon={<AlertTriangle size={18} />}
          title={t.missingRoadDataTitle}
        >
          <Stack gap="xs">
            <Text size="sm">
              {t.missingRoadDataBody}{' '}
              <Text span fw={600} className="tabular-nums">
                ({plan.roadDataCoverage.coveragePct}%)
              </Text>
            </Text>
            {plan.roadDataCoverage.canOfferMainRoadSubstitute && (
              <Button
                size="xs"
                variant="filled"
                color="calciteEmber"
                c="#1E2023"
                leftSection={<Route size={15} />}
                loading={loadingSubstitute}
                onClick={onFetchMainRoadSubstitute}
              >
                {loadingSubstitute ? t.loadingMainRoadSubstitute : t.fetchMainRoadSubstitute}
              </Button>
            )}
          </Stack>
        </Alert>
      )}

      {plan.route.isMainRoadSubstitute && (
        <Alert
          color="teal"
          variant="light"
          icon={<Route size={18} />}
          title={t.usingMainRoadSubstituteBadge}
        >
          <Group justify="space-between" align="center" wrap="wrap" gap="xs">
            <Text size="sm">
              {plan.route.summary} ({plan.roadDataCoverage.coveragePct}% coverage)
            </Text>
            <Button size="xs" variant="subtle" onClick={onReturnToPrimaryRoute}>
              {t.returnToPrimaryRoute}
            </Button>
          </Group>
        </Alert>
      )}

      <Text fw={600} size="sm">
        {t.hazardsTitle}
      </Text>

      {slot.hazards.length === 0 ? (
        <Card p="md">
          <Group gap="sm">
            <ThemeIcon color="teal" variant="light" size="lg" radius="md">
              <ShieldCheck size={20} />
            </ThemeIcon>
            <div>
              <Text fw={600} size="sm">
                {t.noHazardsForSlot}
              </Text>
              <Text size="xs" c="dimmed">
                {t.allClearSummary}
              </Text>
            </div>
          </Group>
        </Card>
      ) : (
        slot.hazards.map((hazard) => {
          const title = language === 'fi' ? hazard.titleFi : hazard.titleEn;
          const detail = language === 'fi' ? hazard.detailFi : hazard.detailEn;
          const severityColor =
            hazard.severity === 'severe'
              ? 'red'
              : hazard.severity === 'high'
                ? 'calciteEmber'
                : hazard.severity === 'moderate'
                  ? 'yellow'
                  : 'gray';

          return (
            <Card key={hazard.id} p="sm">
              <Group justify="space-between" align="flex-start" wrap="nowrap" gap="xs">
                <Group gap="xs" align="flex-start" wrap="nowrap">
                  <ThemeIcon color={severityColor} variant="light" radius="md" size="md" mt={2}>
                    <HazardIcon category={hazard.category} />
                  </ThemeIcon>
                  <div>
                    <Text fw={600} size="sm">
                      {title}
                    </Text>
                    <Text size="xs" c="dimmed" className="tabular-nums">
                      {formatTime(hazard.startTime, language)}–
                      {formatTime(hazard.endTime, language)} (+{hazard.offsetStartMinutes}–
                      {hazard.offsetEndMinutes} min) · {Math.round(hazard.fromKm)}–
                      {Math.round(hazard.toKm)} km · {hazard.locationLabel}
                    </Text>
                    <Text size="sm" mt={4}>
                      {detail}
                    </Text>
                  </div>
                </Group>
                <Badge size="xs" variant="outline" color={severityColor}>
                  {hazard.source.toUpperCase()}
                </Badge>
              </Group>

              {hazard.cameras.length > 0 && (
                <Group gap="xs" mt="sm">
                  {hazard.cameras.map((cam) => (
                    <Button
                      key={cam.stationId}
                      size="xs"
                      variant="light"
                      color="gray"
                      leftSection={<Camera size={14} />}
                      onClick={() => setActiveCamera(cam)}
                    >
                      {t.cameraPreviewLabel}: {cam.stationName}
                    </Button>
                  ))}
                </Group>
              )}
            </Card>
          );
        })
      )}

      <Modal
        opened={Boolean(activeCamera)}
        onClose={() => setActiveCamera(null)}
        title={activeCamera?.stationName ?? t.cameraPreviewLabel}
        size="lg"
        centered
      >
        {activeCamera && (
          <Stack gap="xs">
            <Image
              src={activeCamera.imageUrl}
              alt={activeCamera.stationName}
              radius="md"
              fallbackSrc="/icon.svg"
            />
            <Text size="xs" c="dimmed" className="tabular-nums">
              {t.cameraCapturedAt}: {formatTime(activeCamera.capturedAt, language)} · Fintraffic
              Digitraffic (CC BY 4.0)
            </Text>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}
