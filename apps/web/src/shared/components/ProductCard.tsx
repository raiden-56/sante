import { memo } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Card, IconButton, Typography, useTheme } from '@mui/material';
import { accentText, categoryColor, market, soft } from '@/app/market';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { formatINR, type ProductCardDTO } from '@santhe/shared';
import { ProductImage } from './ProductImage';

/** English or Kannada name depending on the active language (falls back to English). */
export function localName(name: string, nameKn: string | null | undefined, lang: string): string {
  return lang.startsWith('kn') && nameKn ? nameKn : name;
}

/** Catalogue reference price shown when no delivery point is chosen (not purchasable as such). */
export interface CardListPrice {
  variantId: string;
  variantLabel: string;
  mrpPaise: number;
  pricePaise: number;
}

export interface ProductCardProps {
  /** Card DTO from the catalogue API. `offer` is the best offer for the customer's location. */
  product: ProductCardDTO & { listPrice?: CardListPrice | null };
  /** Units of the offer's variant already in the cart of the offer's source. 0 shows the ADD button. */
  quantity?: number;
  /** First add (quantity 0 → 1). */
  onAdd?: () => void;
  onIncrement?: () => void;
  onDecrement?: () => void;
  /** Called from the "Set location" button when there is no delivery point yet. */
  onRequestLocation?: () => void;
  /** Disables the controls while a cart update is in flight. */
  busy?: boolean;
  /** Product page link. Default `/p/{slug}`. */
  href?: string;
  /** `rail` gives the card a fixed width for horizontal carousels. */
  layout?: 'grid' | 'rail';
}

const MotionBox = motion.create(Box);

/**
 * Product tile: image/placeholder, EN/KN name, variant, price/MRP/discount, ETA chip and an
 * ADD button that becomes a quantity stepper. Purchasable only with an in-stock offer.
 */
export const ProductCard = memo(function ProductCard({
  product,
  quantity = 0,
  onAdd,
  onIncrement,
  onDecrement,
  onRequestLocation,
  busy,
  href,
  layout = 'grid',
}: ProductCardProps) {
  const { t, i18n } = useTranslation('customer');
  const theme = useTheme();
  const offer = product.offer;
  const name = localName(product.name, product.nameKn, i18n.language);
  const price = offer?.pricePaise ?? product.listPrice?.pricePaise ?? null;
  const mrp = offer?.mrpPaise ?? product.listPrice?.mrpPaise ?? null;
  const label = offer?.variantLabel ?? product.listPrice?.variantLabel ?? '';
  const pct = offer ? offer.discountPct : mrp && price && mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  const canBuy = !!offer?.inStock;
  const maxQty = offer?.availableQty ?? 0;
  const link = href ?? `/p/${product.slug}`;

  let blocked: string | null = null;
  if (!offer && !(product.listPrice && onRequestLocation)) blocked = t('product.notNearby');
  else if (offer && !offer.inStock) blocked = t('product.outOfStock');

  const color = categoryColor(product.categorySlug);

  return (
    <Card
      component="article"
      aria-label={name}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        width: layout === 'rail' ? { xs: 152, sm: 176 } : 'auto',
        flexShrink: 0,
        p: 1,
        gap: 0.6,
        position: 'relative',
        borderColor: 'transparent',
        boxShadow: theme.palette.mode === 'dark' ? 'none' : '0 1px 3px rgba(35,38,42,0.08)',
        transition: 'box-shadow .2s ease, transform .2s ease',
        '&:hover': { boxShadow: '0 10px 24px rgba(35,38,42,0.12)', transform: 'translateY(-2px)' },
      }}
    >
      <Box
        component={RouterLink}
        to={link}
        sx={{ position: 'relative', display: 'block', color: 'inherit', borderRadius: 1, overflow: 'hidden', bgcolor: soft(theme, color, 0.7) }}
        aria-hidden
        tabIndex={-1}
      >
        <ProductImage name={product.name} categorySlug={product.categorySlug} src={product.imageUrl} />
        {pct > 0 && (
          // ribbon in chilli red, like a price tag pinned to a market basket
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              left: 8,
              bgcolor: market.chilli.main,
              color: market.chilli.ink,
              px: 0.6,
              pt: 0.4,
              pb: 0.9,
              fontSize: 10.5,
              fontWeight: 800,
              lineHeight: 1.05,
              textAlign: 'center',
              textTransform: 'uppercase',
              maxWidth: 38,
              clipPath: 'polygon(0 0, 100% 0, 100% 100%, 50% 82%, 0 100%)',
            }}
          >
            {t('product.off', { pct })}
          </Box>
        )}
        {product.isLocalSpecial && (
          <Box
            sx={{ position: 'absolute', bottom: 6, left: 6, bgcolor: market.leaf.main, color: market.leaf.ink, px: 0.75, py: 0.25, borderRadius: 1, fontSize: 10.5, fontWeight: 700 }}
          >
            {t('product.localSpecial')}
          </Box>
        )}
      </Box>

      {offer?.etaMinutes != null && offer.inStock && (
        <Box
          sx={{
            alignSelf: 'flex-start',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.25,
            px: 0.6,
            py: 0.15,
            borderRadius: 1,
            bgcolor: soft(theme, 'turmeric', 1.6),
            color: accentText(theme, 'turmeric'),
            fontSize: 10.5,
            fontWeight: 800,
            textTransform: 'uppercase',
            letterSpacing: '0.02em',
          }}
        >
          <BoltOutlinedIcon sx={{ fontSize: 13 }} />
          {t('units.min', { min: offer.etaMinutes })}
        </Box>
      )}

      <Typography
        component={RouterLink}
        to={link}
        variant="body2"
        fontWeight={600}
        sx={{
          color: 'text.primary',
          textDecoration: 'none',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
          minHeight: '2.6em',
          lineHeight: 1.3,
        }}
      >
        {name}
      </Typography>
      <Typography variant="caption" color="text.secondary" noWrap>
        {label}
        {offer && offer.inStock && offer.availableQty <= 5 ? ` · ${t('product.onlyLeft', { count: offer.availableQty })}` : ''}
      </Typography>

      <Box className="mt-auto flex items-end justify-between gap-1" sx={{ minHeight: 40 }}>
        <Box sx={{ minWidth: 0 }}>
          {price != null && (
            <Typography fontWeight={700} fontSize={15} lineHeight={1.2} data-testid="price">
              {formatINR(price)}
            </Typography>
          )}
          {mrp != null && price != null && mrp > price && (
            <Typography variant="caption" color="text.secondary" sx={{ textDecoration: 'line-through' }} aria-label={`${t('product.mrp')} ${formatINR(mrp)}`}>
              {formatINR(mrp)}
            </Typography>
          )}
        </Box>

        <AnimatePresence mode="wait" initial={false}>
          {blocked ? (
            <Typography key="blocked" variant="caption" color="text.secondary" sx={{ textAlign: 'right', maxWidth: 80, lineHeight: 1.2 }}>
              {blocked}
            </Typography>
          ) : !offer ? (
            <Button key="loc" size="small" variant="outlined" onClick={onRequestLocation} sx={{ minHeight: 32, px: 1, fontSize: 12 }}>
              {t('product.chooseLocation')}
            </Button>
          ) : quantity <= 0 ? (
            <MotionBox key="add" initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.85, opacity: 0 }} transition={{ duration: 0.15 }}>
              <Button
                size="small"
                variant="outlined"
                disabled={!canBuy || busy}
                onClick={onAdd}
                aria-label={`${t('product.add')} ${name}`}
                sx={{
                  minHeight: 34,
                  minWidth: 66,
                  fontWeight: 800,
                  borderWidth: 1.5,
                  color: accentText(theme, 'leaf'),
                  borderColor: market.leaf.main,
                  bgcolor: soft(theme, 'leaf', 0.8),
                  '&:hover': { borderWidth: 1.5, borderColor: market.leaf.main, bgcolor: market.leaf.main, color: market.leaf.ink },
                }}
              >
                {t('product.add').toUpperCase()}
              </Button>
            </MotionBox>
          ) : (
            <MotionBox
              key="stepper"
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.85, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 500, damping: 30 }}
              sx={{ display: 'flex', alignItems: 'center', bgcolor: market.leaf.main, color: market.leaf.ink, borderRadius: '4px', height: 34 }}
              role="group"
              aria-label={t('product.inCart', { count: quantity })}
            >
              <IconButton size="small" onClick={onDecrement} disabled={busy} aria-label={t('product.decrease')} sx={{ color: 'inherit', width: 30, height: 34 }}>
                <RemoveIcon fontSize="small" />
              </IconButton>
              <Box sx={{ minWidth: 20, textAlign: 'center', overflow: 'hidden', fontWeight: 700, fontSize: 14 }} aria-live="polite">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span key={quantity} initial={{ y: 10, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -10, opacity: 0 }} style={{ display: 'inline-block' }}>
                    {quantity}
                  </motion.span>
                </AnimatePresence>
              </Box>
              <IconButton
                size="small"
                onClick={onIncrement}
                disabled={busy || quantity >= maxQty}
                aria-label={t('product.increase')}
                sx={{ color: 'inherit', width: 30, height: 34, '&.Mui-disabled': { color: 'rgba(255,255,255,0.5)' } }}
              >
                <AddIcon fontSize="small" />
              </IconButton>
            </MotionBox>
          )}
        </AnimatePresence>
      </Box>
    </Card>
  );
});
