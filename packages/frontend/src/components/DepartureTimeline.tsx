import { Badge, Card, Group, Text, Tooltip, useComputedColorScheme } from '@mantine/core';
import type { DepartureSlot, Language, TranslationCatalog } from '@when-should-i-travel/shared';
import { Moon, Star, Sun, Sunrise } from 'lucide-react';
import { getTierColorHex } from '../theme/calciteTheme.js';

interface DepartureTimelineProps {
  t: TranslationCatalog;
  language: Language;
  slots: DepartureSlot[];
  recommendedIndex: number;
  selectedIndex: number;
  prunedSlotCount: number;
  onSelectSlot: (index: number) => void;
}

function formatLocalTime(iso: string, language: Language): string {
  return new Intl.DateTimeFormat(language === 'fi' ? 'fi-FI' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}

export function DepartureTimeline({
  t,
  language,
  slots,
  recommendedIndex,
  selectedIndex,
  prunedSlotCount,
  onSelectSlot,
}: DepartureTimelineProps) {
  const colorScheme = useComputedColorScheme('light');
  const isDark = colorScheme === 'dark';

  return (
    <Card p="md">
      <Group justify="space-between" mb="xs" wrap="wrap" gap="xs">
        <Text fw={600} size="sm">
          {t.timelineTitle}
        </Text>
        {prunedSlotCount > 0 && (
          <Badge variant="light" color="gray" size="sm">
            {prunedSlotCount} {t.timelinePrunedNote}
          </Badge>
        )}
      </Group>

      <div className="timeline-scroll" role="listbox" aria-label={t.timelineTitle}>
        {slots.map((slot, index) => {
          const isSelected = index === selectedIndex;
          const isRecommended = index === recommendedIndex;
          const barColor = getTierColorHex(slot.tier, isDark);
          const barHeight = Math.max(12, Math.round((slot.score / 100) * 48));
          const LightIcon =
            slot.dominantLight === 'daylight'
              ? Sun
              : slot.dominantLight === 'dark'
                ? Moon
                : Sunrise;
          const ribbonColor =
            slot.dominantLight === 'daylight'
              ? '#EDBF9B'
              : slot.dominantLight === 'dark'
                ? 'var(--darkness-ribbon)'
                : '#8C8B8A';

          const depLabel = formatLocalTime(slot.departureTime, language);
          const arrLabel = formatLocalTime(slot.arrivalTime, language);

          return (
            <Tooltip
              key={slot.departureTime}
              label={`${t.leaveAt} ${depLabel} → ${t.arriveBy} ${arrLabel} · ${slot.score}/100`}
            >
              <button
                type="button"
                role="option"
                aria-selected={isSelected}
                data-selected={isSelected}
                className="timeline-slot-btn"
                onClick={() => onSelectSlot(index)}
              >
                {isRecommended && (
                  <Star
                    size={12}
                    fill="#FD7B41"
                    color="#FD7B41"
                    aria-label={t.bestDepartureLabel}
                  />
                )}
                <div
                  style={{
                    width: 24,
                    height: barHeight,
                    borderRadius: 6,
                    backgroundColor: barColor,
                    transition: 'height 180ms ease',
                  }}
                />
                <div
                  style={{
                    width: '100%',
                    height: 4,
                    borderRadius: 4,
                    backgroundColor: ribbonColor,
                  }}
                  title={slot.dominantLight}
                />
                <Group gap={2} wrap="nowrap">
                  <LightIcon size={10} />
                  <Text size="xs" fw={isSelected ? 700 : 500} className="tabular-nums">
                    {depLabel}
                  </Text>
                </Group>
              </button>
            </Tooltip>
          );
        })}
      </div>
    </Card>
  );
}
