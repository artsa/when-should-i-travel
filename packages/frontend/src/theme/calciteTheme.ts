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

export function getTierColorHex(tier: SafetyTier, isDark: boolean): string {
  switch (tier) {
    case 'good':
      return isDark ? '#4CAF82' : '#2E7D5B';
    case 'moderate':
      return isDark ? '#EDBF9B' : '#D9822B';
    case 'poor':
      return '#FD7B41';
    case 'severe':
      return isDark ? '#E85D4A' : '#C43B2B';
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
