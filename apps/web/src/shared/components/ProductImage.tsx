import { useState } from 'react';
import { Box, useTheme, type SxProps, type Theme } from '@mui/material';
import { accentText, categoryColor, soft } from '@/app/market';

/** Category → [tile background, accent] pairs, all from the cream/green/orange palette. */
const TINTS: Array<[RegExp, string, string]> = [
  [/fruit|vegetable/, '#E3EFD9', '#2A7149'],
  [/dairy|breakfast/, '#F4EEDD', '#7B5B1E'],
  [/staple|rice|atta|flour|dal|pulse/, '#F3E6CC', '#8A5A17'],
  [/oil|masala/, '#FBE6D4', '#C8641E'],
  [/snack|namkeen/, '#F7E2CF', '#A4501A'],
  [/bakery/, '#F5E7D6', '#8C5A2B'],
  [/beverage/, '#E6EEE3', '#3B6B4A'],
  [/household/, '#E7ECE6', '#40604B'],
  [/personal|baby/, '#F3EBDB', '#6B5A3E'],
  [/stationery|electronic/, '#E9EAE4', '#4A4F55'],
  [/pharmacy/, '#E4EEE8', '#1F5D3A'],
  [/festive|pooja/, '#FBE3CF', '#B3561C'],
];

export function tintFor(categorySlug: string | null | undefined): { bg: string; fg: string } {
  const slug = categorySlug ?? '';
  for (const [re, bg, fg] of TINTS) if (re.test(slug)) return { bg, fg };
  return { bg: '#EEF5EF', fg: '#1F5D3A' };
}

export interface ProductImageProps {
  /** Product name; its first letter is used for the placeholder and it is the image's alt text. */
  name: string;
  /** Used to tint the placeholder so products of one category look related. */
  categorySlug?: string | null;
  /** Real image URL. When absent or failing to load, the designed placeholder is shown. */
  src?: string | null;
  /** Square edge in px, or '100%' to fill the parent (aspect-ratio 1). Default '100%'. */
  size?: number | '100%';
  /** Corner radius in px. Default 4 (the app-wide radius). */
  radius?: number;
  sx?: SxProps<Theme>;
}

/**
 * Product picture (lazy-loaded, cropped to a square) with a designed fallback: a category-tinted
 * cream/green tile with the product's initial, shown when there is no image or it fails to load.
 */
export function ProductImage({ name, categorySlug, src, size = '100%', radius = 4, sx }: ProductImageProps) {
  const [failed, setFailed] = useState(false);
  const theme = useTheme();
  const color = categoryColor(categorySlug);
  const bg = soft(theme, color);
  const fg = accentText(theme, color);
  const initial = (name.trim()[0] ?? 'S').toUpperCase();
  const dimension = size === '100%' ? { width: '100%', aspectRatio: '1 / 1' } : { width: size, height: size };

  return (
    <Box
      sx={{
        ...dimension,
        position: 'relative',
        overflow: 'hidden',
        borderRadius: `${radius}px`,
        bgcolor: bg,
        flexShrink: 0,
        ...((sx as object) ?? {}),
      }}
    >
      {src && !failed ? (
        <Box
          component="img"
          src={src}
          alt={name}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <Box
          role="img"
          aria-label={name}
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            // a faint woven pattern, reminiscent of a market basket
            backgroundImage: `radial-gradient(${fg}14 1px, transparent 1.2px)`,
            backgroundSize: '10px 10px',
          }}
        >
          <Box
            component="span"
            aria-hidden
            sx={{
              fontFamily: '"Fraunces", Georgia, serif',
              fontWeight: 700,
              color: fg,
              opacity: 0.85,
              fontSize: typeof size === 'number' ? Math.max(14, size * 0.42) : 'clamp(1.4rem, 9vw, 3.2rem)',
              lineHeight: 1,
              userSelect: 'none',
            }}
          >
            {initial}
          </Box>
          <Box
            aria-hidden
            sx={{ position: 'absolute', left: '14%', right: '14%', bottom: '14%', height: 3, borderRadius: 1, bgcolor: fg, opacity: 0.18 }}
          />
        </Box>
      )}
    </Box>
  );
}
