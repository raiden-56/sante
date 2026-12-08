import type { ReactElement } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Typography, useTheme } from '@mui/material';
import { useTranslation } from 'react-i18next';
import type { CategoryDTO } from '@santhe/shared';
import GrassOutlinedIcon from '@mui/icons-material/GrassOutlined';
import LocalDrinkOutlinedIcon from '@mui/icons-material/LocalDrinkOutlined';
import RiceBowlOutlinedIcon from '@mui/icons-material/RiceBowlOutlined';
import OpacityOutlinedIcon from '@mui/icons-material/OpacityOutlined';
import CookieOutlinedIcon from '@mui/icons-material/CookieOutlined';
import BakeryDiningOutlinedIcon from '@mui/icons-material/BakeryDiningOutlined';
import LocalCafeOutlinedIcon from '@mui/icons-material/LocalCafeOutlined';
import CleaningServicesOutlinedIcon from '@mui/icons-material/CleaningServicesOutlined';
import FaceRetouchingNaturalOutlinedIcon from '@mui/icons-material/FaceRetouchingNaturalOutlined';
import ChildFriendlyOutlinedIcon from '@mui/icons-material/ChildFriendlyOutlined';
import EditNoteOutlinedIcon from '@mui/icons-material/EditNoteOutlined';
import CableOutlinedIcon from '@mui/icons-material/CableOutlined';
import MedicalServicesOutlinedIcon from '@mui/icons-material/MedicalServicesOutlined';
import LocalFloristOutlinedIcon from '@mui/icons-material/LocalFloristOutlined';
import ShoppingBasketOutlinedIcon from '@mui/icons-material/ShoppingBasketOutlined';
import { accentText, categoryColor, soft } from '@/app/market';
import { localName } from './ProductCard';

const ICONS: Array<[RegExp, ReactElement]> = [
  [/fruit|vegetable/, <GrassOutlinedIcon key="g" fontSize="inherit" />],
  [/dairy|breakfast/, <LocalDrinkOutlinedIcon key="d" fontSize="inherit" />],
  [/staple|rice|atta|flour|dal/, <RiceBowlOutlinedIcon key="r" fontSize="inherit" />],
  [/oil|masala/, <OpacityOutlinedIcon key="o" fontSize="inherit" />],
  [/snack|namkeen/, <CookieOutlinedIcon key="s" fontSize="inherit" />],
  [/bakery/, <BakeryDiningOutlinedIcon key="b" fontSize="inherit" />],
  [/beverage/, <LocalCafeOutlinedIcon key="bv" fontSize="inherit" />],
  [/household/, <CleaningServicesOutlinedIcon key="h" fontSize="inherit" />],
  [/personal/, <FaceRetouchingNaturalOutlinedIcon key="p" fontSize="inherit" />],
  [/baby/, <ChildFriendlyOutlinedIcon key="bb" fontSize="inherit" />],
  [/stationery/, <EditNoteOutlinedIcon key="st" fontSize="inherit" />],
  [/electronic/, <CableOutlinedIcon key="e" fontSize="inherit" />],
  [/pharmacy/, <MedicalServicesOutlinedIcon key="m" fontSize="inherit" />],
  [/festive|pooja/, <LocalFloristOutlinedIcon key="f" fontSize="inherit" />],
];

export interface CategoryCardProps {
  /** Category; `productCount` is shown when provided. */
  category: CategoryDTO & { productCount?: number };
  /** Link target. Default `/c/{slug}`. */
  href?: string;
  /** `tile` (square icon + label, for grids/rails) or `row` (wide list item). */
  variant?: 'tile' | 'row';
}

/** Category tile in its own market colour (pastel tile, bold accent icon) with the EN/KN name. */
export function CategoryCard({ category, href, variant = 'tile' }: CategoryCardProps) {
  const { t, i18n } = useTranslation('customer');
  const theme = useTheme();
  const color = categoryColor(category.slug);
  const icon = ICONS.find(([re]) => re.test(category.slug))?.[1] ?? <ShoppingBasketOutlinedIcon fontSize="inherit" />;
  const name = localName(category.name, category.nameKn, i18n.language);
  const iconBox = (
    <Box
      aria-hidden
      sx={{
        position: 'relative',
        overflow: 'hidden',
        bgcolor: soft(theme, color),
        color: accentText(theme, color),
        borderRadius: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: variant === 'tile' ? { xs: 34, sm: 40 } : 26,
        transition: 'transform .18s ease',
        // a sun-like disc behind the icon gives each tile a little depth
        '&::before':
          variant === 'tile'
            ? { content: '""', position: 'absolute', width: '62%', aspectRatio: '1', borderRadius: '50%', bgcolor: soft(theme, color, 1.4) }
            : undefined,
        '& > *': { position: 'relative' },
      }}
      className={variant === 'tile' ? 'aspect-square w-full' : 'h-12 w-12 shrink-0'}
    >
      {category.imageUrl ? <Box component="img" src={category.imageUrl} alt="" loading="lazy" sx={{ width: '70%', height: '70%', objectFit: 'contain' }} /> : icon}
    </Box>
  );

  if (variant === 'row') {
    return (
      <Box
        component={RouterLink}
        to={href ?? `/c/${category.slug}`}
        className="flex items-center gap-3 rounded-xl p-2"
        sx={{ color: 'text.primary', textDecoration: 'none', '&:hover': { bgcolor: 'action.hover' } }}
      >
        {iconBox}
        <Box sx={{ minWidth: 0 }}>
          <Typography fontWeight={600} noWrap>
            {name}
          </Typography>
          {category.productCount != null && (
            <Typography variant="caption" color="text.secondary">
              {t('categories.products', { count: category.productCount })}
            </Typography>
          )}
        </Box>
      </Box>
    );
  }

  return (
    <Box
      component={RouterLink}
      to={href ?? `/c/${category.slug}`}
      className="flex flex-col items-center gap-1.5 text-center"
      sx={{
        color: 'text.primary',
        textDecoration: 'none',
        '&:hover > div:first-of-type': { transform: 'translateY(-3px)' },
        '&:hover .MuiTypography-root': { color: accentText(theme, color) },
      }}
    >
      {iconBox}
      <Typography variant="caption" fontWeight={700} sx={{ fontSize: 12.5, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
        {name}
      </Typography>
    </Box>
  );
}
