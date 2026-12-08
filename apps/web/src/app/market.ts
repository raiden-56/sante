import { alpha, type Theme } from '@mui/material/styles';

/**
 * SANTHE "market" palette – the colours of a Gadag santhe: turmeric, chilli, mango, leaf, coconut,
 * kokum. Used for the storefront's bright accents (category tiles, offer bands, ribbons) on top of
 * the forest-green brand. `soft` tints are computed from `main`, so they also work in dark mode.
 */
export const market = {
  forest: { main: '#1F5D3A', ink: '#FFFFFF' },
  leaf: { main: '#23934F', ink: '#FFFFFF' },
  turmeric: { main: '#F4B926', ink: '#3D2A00' },
  mango: { main: '#EE7D22', ink: '#FFFFFF' },
  chilli: { main: '#D6362A', ink: '#FFFFFF' },
  kokum: { main: '#A3294F', ink: '#FFFFFF' },
  teal: { main: '#11877B', ink: '#FFFFFF' },
  coconut: { main: '#8A6236', ink: '#FFFFFF' },
} as const;

export type MarketColor = keyof typeof market;

/** Pastel background for tiles/bands in light mode; a deeper wash in dark mode. */
export function soft(theme: Theme, color: MarketColor, strength = 1): string {
  const m = market[color].main;
  return theme.palette.mode === 'dark' ? alpha(m, 0.2 * strength) : alpha(m, 0.13 * strength);
}

/** Readable accent text on a soft background (darker in light mode, lighter in dark mode). */
export function accentText(theme: Theme, color: MarketColor): string {
  const m = market[color].main;
  if (theme.palette.mode === 'dark') return color === 'forest' ? '#7CC79A' : m;
  // turmeric is too light for text on a pale tile
  return color === 'turmeric' ? '#8A6100' : m;
}

/** One stable colour per catalogue category. */
const CATEGORY_COLORS: Array<[RegExp, MarketColor]> = [
  [/vegetable/, 'leaf'],
  [/fruit/, 'mango'],
  [/dairy|breakfast/, 'turmeric'],
  [/rice|grain|millet/, 'coconut'],
  [/atta|flour/, 'coconut'],
  [/dal|pulse|staple/, 'turmeric'],
  [/oil|masala/, 'chilli'],
  [/snack|namkeen/, 'mango'],
  [/bakery/, 'coconut'],
  [/beverage/, 'teal'],
  [/household/, 'teal'],
  [/personal/, 'kokum'],
  [/baby/, 'turmeric'],
  [/stationery/, 'forest'],
  [/electronic/, 'teal'],
  [/pharmacy/, 'leaf'],
  [/festive|pooja/, 'chilli'],
];

export function categoryColor(slug: string | null | undefined): MarketColor {
  const s = slug ?? '';
  return CATEGORY_COLORS.find(([re]) => re.test(s))?.[1] ?? 'leaf';
}
