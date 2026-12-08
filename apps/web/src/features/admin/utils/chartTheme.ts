import { useMemo } from 'react';
import { useTheme } from '@mui/material';

/**
 * Chart colours for the admin console, drawn from the SANTHE tokens (forest green + restrained orange).
 * Validated with the dataviz palette checker (lightness band, chroma floor, CVD separation ≥ 8, contrast ≥ 3:1)
 * against a white surface (light) and #1C201D-ish surface (dark). Dark mode uses its own steps, not a flip.
 * Slot order is fixed: series 1 is always green, series 2 always orange. No chart here needs a third hue;
 * anything more becomes a table or small multiples.
 */
export const CHART_PALETTE = {
  light: { series: ['#1B7242', '#D67C2C'] as const },
  dark: { series: ['#55A877', '#D9762A'] as const },
};

export type ChartMode = keyof typeof CHART_PALETTE;

export interface ChartTheme {
  series: readonly [string, string];
  /** Recessive hairline grid and axis colour. */
  grid: string;
  /** Axis tick text (text token, never a series colour). */
  axisText: string;
  text: string;
  surface: string;
  tooltipBg: string;
  tooltipBorder: string;
}

export function chartTheme(mode: ChartMode, palette: { divider: string; textSecondary: string; textPrimary: string; paper: string }): ChartTheme {
  return {
    series: CHART_PALETTE[mode].series,
    grid: palette.divider,
    axisText: palette.textSecondary,
    text: palette.textPrimary,
    surface: palette.paper,
    tooltipBg: palette.paper,
    tooltipBorder: palette.divider,
  };
}

/** Theme-aware chart colours (reads the MUI palette so axes/grid stay readable in dark mode). */
export function useChartTheme(): ChartTheme {
  const theme = useTheme();
  return useMemo(
    () =>
      chartTheme(theme.palette.mode, {
        divider: theme.palette.divider,
        textSecondary: theme.palette.text.secondary,
        textPrimary: theme.palette.text.primary,
        paper: theme.palette.background.paper,
      }),
    [theme],
  );
}

/**
 * One-sentence summary used as the chart's accessible name, e.g.
 * "Daily revenue, 30 points, from ₹0 to ₹4.2K; highest 08 Dec (₹4.2K)."
 */
export function seriesSummary(title: string, points: Array<{ label: string; value: number }>, fmt: (v: number) => string): string {
  if (!points.length) return `${title}: no data`;
  let max = points[0]!;
  let min = points[0]!;
  let total = 0;
  for (const p of points) {
    if (p.value > max.value) max = p;
    if (p.value < min.value) min = p;
    total += p.value;
  }
  return `${title}, ${points.length} points, from ${fmt(min.value)} to ${fmt(max.value)}; highest ${max.label} (${fmt(max.value)}); total ${fmt(total)}.`;
}

/** "2026-12-08" → "08 Dec"; "2026-12" → "Dec 26"; other labels unchanged. */
export function shortLabel(label: string): string {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(label);
  if (m) return `${m[3]} ${months[Number(m[2]) - 1] ?? ''}`;
  m = /^(\d{4})-(\d{2})$/.exec(label);
  if (m) return `${months[Number(m[2]) - 1] ?? ''} ${m[1]!.slice(2)}`;
  return label;
}

/** Round axis maximum up to a clean number so ticks read 0 / 1,000 / 2,000. */
export function niceMax(v: number): number {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}
