import { createTheme, type MantineColorsTuple } from '@mantine/core';
import type { SafetyTier } from '@when-should-i-travel/shared';

/**
 * Figma Color Scheme 20: Calcite
 * Core swatches: #DDDCDB (Stone), #FD7B41 (Ember), #EDBF9B (Peach), #3C4044 (Charcoal)
 */
const calciteEmber: MantineColorsTuple = [
  '#FFF2EB',
  '#FDE2D2',
  '#EDBF9B', // Calcite Peach
  '#F9A87D',
  '#FD8F5A',
  '#FD7B41', // Calcite Ember (primary brand)
  '#E0632B',
  '#C84E17', // WCAG AA accessible small text on light surfaces
  '#9E3C10',
  '#762B0A',
];

const calciteSlate: MantineColorsTuple = [
  '#F5F4F3',
  '#DDDCDB', // Calcite Stone
  '#C8C6C4',
  '#ACA9A6',
  '#8C8B8A',
  '#6E7073',
  '#52575C',
  '#3C4044', // Calcite Charcoal
  '#2B2E32',
  '#1E2023',
];

export const CALCITE_THEME = createTheme({
  fontFamily: "'Open Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  headings: {
    fontFamily: "'Open Sans', -apple-system, BlinkMacSystemFont, sans-serif",
    fontWeight: '700',
  },
  primaryColor: 'calciteEmber',
  primaryShade: { light: 5, dark: 5 },
  defaultRadius: 'md',
  colors: {
    calciteEmber,
    calciteSlate,
  },
  components: {
    Button: {
      defaultProps: {
        radius: 'md',
      },
    },
    Card: {
      defaultProps: {
        radius: 'lg',
        withBorder: true,
      },
    },
  },
});

type RgbTuple = [number, number, number];

const SCORE_STOPS_LIGHT: Array<{ score: number; rgb: RgbTuple }> = [
  { score: 0, rgb: [201, 42, 42] }, // Red (#C92A2A)
  { score: 35, rgb: [253, 123, 65] }, // Calcite Ember (#FD7B41)
  { score: 65, rgb: [217, 155, 22] }, // Amber (#D99B16)
  { score: 82, rgb: [116, 178, 36] }, // Yellow-green (#74B224)
  { score: 100, rgb: [28, 150, 74] }, // Green (#1C964A)
];

const SCORE_STOPS_DARK: Array<{ score: number; rgb: RgbTuple }> = [
  { score: 0, rgb: [240, 82, 82] }, // Red (#F05252)
  { score: 35, rgb: [253, 123, 65] }, // Calcite Ember (#FD7B41)
  { score: 65, rgb: [245, 197, 66] }, // Amber (#F5C542)
  { score: 82, rgb: [154, 214, 62] }, // Yellow-green (#9AD63E)
  { score: 100, rgb: [52, 211, 153] }, // Green (#34D399)
];

function toHexChannel(value: number): string {
  return Math.round(Math.min(255, Math.max(0, value)))
    .toString(16)
    .padStart(2, '0');
}

/**
 * Maps a continuous 0–100 safety score to a smooth red → orange → amber → green spectrum.
 */
export function getScoreColorHex(score: number, isDark: boolean): string {
  const clamped = Math.max(0, Math.min(100, score));
  const stops = isDark ? SCORE_STOPS_DARK : SCORE_STOPS_LIGHT;

  for (let i = 1; i < stops.length; i++) {
    const prev = stops[i - 1];
    const next = stops[i];
    if (!prev || !next) continue;
    if (clamped <= next.score) {
      const ratio = (clamped - prev.score) / Math.max(1, next.score - prev.score);
      const r = prev.rgb[0] + (next.rgb[0] - prev.rgb[0]) * ratio;
      const g = prev.rgb[1] + (next.rgb[1] - prev.rgb[1]) * ratio;
      const b = prev.rgb[2] + (next.rgb[2] - prev.rgb[2]) * ratio;
      return `#${toHexChannel(r)}${toHexChannel(g)}${toHexChannel(b)}`;
    }
  }

  const last = stops[stops.length - 1]?.rgb ?? [28, 150, 74];
  return `#${toHexChannel(last[0])}${toHexChannel(last[1])}${toHexChannel(last[2])}`;
}

export function getTierColorHex(tier: SafetyTier, isDark: boolean): string {
  switch (tier) {
    case 'good':
      return getScoreColorHex(92, isDark);
    case 'moderate':
      return getScoreColorHex(65, isDark);
    case 'poor':
      return getScoreColorHex(35, isDark);
    case 'severe':
      return getScoreColorHex(10, isDark);
  }
}

export function getTierMantineColor(tier: SafetyTier): string {
  switch (tier) {
    case 'good':
      return 'teal';
    case 'moderate':
      return 'yellow';
    case 'poor':
      return 'calciteEmber';
    case 'severe':
      return 'red';
  }
}
