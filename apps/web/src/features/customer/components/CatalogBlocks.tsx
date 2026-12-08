import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Box, Button, Card, CardActionArea, Chip, IconButton, Rating, Typography, useTheme } from '@mui/material';
import { accentText, categoryColor, market, soft, type MarketColor } from '@/app/market';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderOutlinedIcon from '@mui/icons-material/FavoriteBorderOutlined';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { ReviewDTO, ShopCardDTO } from '@santhe/shared';
import { ProductCard, localName } from '@/shared/components/ProductCard';
import { useCart } from './CartContext';
import { useLocationDialog } from './LocationDialog';
import type { Banner, CatalogCard } from '../types';

/** ProductCard wired to the customer's cart and the location chooser. */
export function ConnectedProductCard({ product, layout }: { product: CatalogCard; layout?: 'grid' | 'rail' }) {
  const cart = useCart();
  const { openLocation } = useLocationDialog();
  const qty = cart.quantityOf(product.offer);
  const offer = product.offer;
  return (
    <ProductCard
      product={product}
      layout={layout}
      quantity={qty}
      busy={cart.isPending(offer)}
      onAdd={offer ? () => void cart.setOfferQuantity(offer, 1) : undefined}
      onIncrement={offer ? () => void cart.setOfferQuantity(offer, qty + 1) : undefined}
      onDecrement={offer ? () => void cart.setOfferQuantity(offer, qty - 1) : undefined}
      onRequestLocation={offer ? undefined : openLocation}
    />
  );
}

/** Section title with a short market-colour bar, so each shelf reads at a glance. */
export function SectionHeader({ title, action, accent = 'leaf', onDark }: { title: ReactNode; action?: ReactNode; accent?: MarketColor; onDark?: boolean }) {
  const theme = useTheme();
  return (
    <Box className="mb-2.5 flex items-end justify-between gap-2">
      <Box>
        <Typography variant="h3" component="h2" sx={{ color: onDark ? '#fff' : 'text.primary', fontSize: { xs: '1.15rem', sm: '1.35rem' } }}>
          {title}
        </Typography>
        <Box aria-hidden sx={{ mt: 0.5, width: 36, height: 4, borderRadius: 1, bgcolor: onDark ? market.turmeric.main : accentText(theme, accent) }} />
      </Box>
      {action}
    </Box>
  );
}

/** Coloured shelf band (offers, local specials, festival, SANTHE store). */
export function Band({ tone, children }: { tone?: MarketColor; children: ReactNode }) {
  const theme = useTheme();
  if (!tone) return <>{children}</>;
  const solid = tone === 'forest';
  return (
    <Box
      sx={{
        position: 'relative',
        overflow: 'hidden',
        borderRadius: 1,
        px: { xs: 1.5, sm: 2.5 },
        py: { xs: 2, sm: 2.5 },
        mx: { xs: -1, sm: 0 },
        bgcolor: solid ? (theme.palette.mode === 'dark' ? '#163C27' : market.forest.main) : soft(theme, tone),
        // two soft discs in the corner – a sun over the market
        '&::before': {
          content: '""',
          position: 'absolute',
          right: -60,
          top: -80,
          width: 220,
          height: 220,
          borderRadius: '50%',
          bgcolor: solid ? 'rgba(244,185,38,0.18)' : soft(theme, tone, 1.2),
          pointerEvents: 'none',
        },
        '& > *': { position: 'relative' },
      }}
    >
      {children}
    </Box>
  );
}

/** Horizontal, swipeable product rail with arrow buttons on desktop; optionally on a coloured band. */
export function ProductRail({
  title,
  subtitle,
  items,
  viewAllHref,
  tone,
  icon,
}: {
  title: string;
  subtitle?: string;
  items: CatalogCard[];
  viewAllHref?: string;
  tone?: MarketColor;
  icon?: ReactNode;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const onDark = tone === 'forest';
  const scroll = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  const arrowSx = {
    display: { xs: 'none', md: 'inline-flex' },
    bgcolor: onDark ? 'rgba(255,255,255,0.14)' : 'background.paper',
    color: onDark ? '#fff' : 'text.primary',
    boxShadow: onDark ? 'none' : '0 1px 3px rgba(0,0,0,0.12)',
    '&:hover': { bgcolor: onDark ? 'rgba(255,255,255,0.24)' : 'background.paper' },
  };
  return (
    <Band tone={tone}>
      <Box component="section" aria-label={title}>
        <SectionHeader
          accent={tone ?? 'leaf'}
          onDark={onDark}
          title={
            <span className="inline-flex items-center gap-2">
              {icon}
              {title}
            </span>
          }
          action={
            <Box className="flex items-center gap-1">
              {viewAllHref && (
                <Button component={RouterLink} to={viewAllHref} size="small" sx={{ fontWeight: 700, color: onDark ? market.turmeric.main : undefined }}>
                  {t('actions.viewAll')}
                </Button>
              )}
              <IconButton size="small" onClick={() => scroll(-1)} aria-label="Scroll left" sx={arrowSx}>
                <ChevronLeftIcon />
              </IconButton>
              <IconButton size="small" onClick={() => scroll(1)} aria-label="Scroll right" sx={arrowSx}>
                <ChevronRightIcon />
              </IconButton>
            </Box>
          }
        />
        {subtitle && (
          <Typography variant="body2" sx={{ mt: -1, mb: 1.5, color: onDark ? 'rgba(255,255,255,0.85)' : 'text.secondary' }}>
            {subtitle}
          </Typography>
        )}
        <Box ref={ref} className="no-scrollbar -mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1" sx={{ scrollPaddingInline: 16 }}>
          {items.map((p) => (
            <Box key={p.id} className="snap-start">
              <ConnectedProductCard product={p} layout="rail" />
            </Box>
          ))}
        </Box>
      </Box>
    </Band>
  );
}

/** Big colourful shortcut tile (e.g. "Fresh vegetables") with up to three product photos. */
export function SpotlightTile({ title, subtitle, href, color, photos, icon }: { title: string; subtitle: string; href: string; color: MarketColor; photos: string[]; icon: ReactNode }) {
  const c = market[color];
  return (
    <Box
      component={RouterLink}
      to={href}
      sx={{
        position: 'relative',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        minHeight: { xs: 132, sm: 168 },
        p: { xs: 1.5, sm: 2 },
        borderRadius: 1,
        bgcolor: c.main,
        color: c.ink,
        textDecoration: 'none',
        transition: 'transform .18s ease, box-shadow .18s ease',
        '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 10px 24px rgba(0,0,0,0.15)' },
        '&::after': { content: '""', position: 'absolute', right: -40, bottom: -50, width: 150, height: 150, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.16)' },
      }}
    >
      <Box sx={{ position: 'relative', zIndex: 1, maxWidth: { xs: '100%', sm: '62%' } }}>
        <Box sx={{ fontSize: 26, lineHeight: 1, mb: 0.5, display: { xs: 'none', sm: 'block' } }} aria-hidden>
          {icon}
        </Box>
        <Typography sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: { xs: 15, sm: 20 }, lineHeight: 1.15, color: 'inherit' }}>{title}</Typography>
        <Typography sx={{ fontSize: { xs: 11, sm: 13 }, opacity: 0.9, mt: 0.25, color: 'inherit', display: { xs: 'none', sm: 'block' } }}>{subtitle}</Typography>
      </Box>
      <Box sx={{ position: 'relative', zIndex: 1, display: 'flex', alignSelf: 'flex-end', mt: 1 }} aria-hidden>
        {photos.slice(0, 3).map((src, i) => (
          <Box
            key={src}
            component="img"
            src={src}
            alt=""
            loading="lazy"
            sx={{
              width: { xs: 40, sm: 58 },
              height: { xs: 40, sm: 58 },
              objectFit: 'cover',
              borderRadius: 1,
              border: '2px solid #fff',
              ml: i === 0 ? 0 : { xs: -1.5, sm: -2 },
              transform: `rotate(${[-6, 3, -2][i]}deg)`,
              boxShadow: '0 4px 10px rgba(0,0,0,0.18)',
              bgcolor: '#fff',
            }}
          />
        ))}
      </Box>
    </Box>
  );
}

/** Row of bright promise pills under the banners. */
export function PromiseStrip({ items }: { items: Array<{ key: string; label: string; color: MarketColor; icon: ReactNode }> }) {
  const theme = useTheme();
  return (
    <Box className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="list">
      {items.map((it) => (
        <Box
          key={it.key}
          role="listitem"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.75,
            flexShrink: 0,
            px: 1.25,
            py: 0.75,
            borderRadius: 1,
            bgcolor: soft(theme, it.color, 1.1),
            color: accentText(theme, it.color),
            fontWeight: 700,
            fontSize: 13,
            '& svg': { fontSize: 18 },
          }}
        >
          {it.icon}
          {it.label}
        </Box>
      ))}
    </Box>
  );
}

/** Shop tile: name, category, open status, distance and API-computed ETA. */
export function ShopCard({ shop, onToggleFavourite, favourite }: { shop: ShopCardDTO; favourite?: boolean; onToggleFavourite?: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const theme = useTheme();
  const color = categoryColor(
    shop.category === 'FRUITS_VEGETABLES' ? 'vegetables' : shop.category === 'DAIRY' ? 'dairy' : shop.category === 'BAKERY' ? 'bakery' : shop.category === 'MEDICAL' ? 'pharmacy' : shop.category === 'SUPERMARKET' ? 'household' : 'staples',
  );
  const name = localName(shop.name, shop.nameKn, i18n.language);
  return (
    <Card sx={{ height: '100%', position: 'relative', borderTop: `4px solid ${market[color].main}`, transition: 'transform .18s ease, box-shadow .18s ease', '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 10px 24px rgba(35,38,42,0.10)' } }}>
      <CardActionArea component={RouterLink} to={`/shops/${shop.id}`} sx={{ p: 1.5, height: '100%', display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 1.5 }}>
        <Box sx={{ width: 56, height: 56, borderRadius: 1, bgcolor: soft(theme, color, 1.3), color: accentText(theme, color), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
          {shop.photo ? <Box component="img" src={shop.photo} alt="" loading="lazy" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <StorefrontOutlinedIcon />}
        </Box>
        <Box sx={{ minWidth: 0, flex: 1, pr: onToggleFavourite ? 4 : 0 }}>
          <Typography fontWeight={700} sx={{ lineHeight: 1.25 }}>
            {name}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
            {t(`shops.category.${shop.category}`)}
            {shop.distanceKm != null ? ` · ${t('units.km', { km: shop.distanceKm.toFixed(1) })}` : ''}
          </Typography>
          <Box className="mt-1 flex flex-wrap items-center gap-1">
            <Chip size="small" color={shop.isOpen ? 'success' : 'default'} variant="outlined" label={shop.isOpen ? t('shops.open') : t('shops.closed')} sx={{ height: 22 }} />
            {shop.isOpen && shop.etaMinutes != null && (
              <Chip size="small" icon={<BoltOutlinedIcon sx={{ fontSize: 14 }} />} label={t('units.min', { min: shop.etaMinutes })} sx={{ height: 22 }} />
            )}
            {shop.ratingCount > 0 && (
              <Typography variant="caption" color="text.secondary">
                ★ {shop.rating.toFixed(1)} ({shop.ratingCount})
              </Typography>
            )}
          </Box>
        </Box>
      </CardActionArea>
      {onToggleFavourite && (
        <IconButton
          onClick={onToggleFavourite}
          aria-pressed={!!favourite}
          aria-label={favourite ? t('shops.unfavourite') : t('shops.favourite')}
          sx={{ position: 'absolute', top: 6, right: 6 }}
          color={favourite ? 'secondary' : 'default'}
        >
          {favourite ? <FavoriteIcon /> : <FavoriteBorderOutlinedIcon />}
        </IconButton>
      )}
    </Card>
  );
}

const BANNER_COLORS: MarketColor[] = ['chilli', 'teal', 'mango', 'forest', 'kokum'];

/** Home carousel built from promotions: bold market colours with a fan of product photos; auto-advances unless reduced motion. */
export function PromoCarousel({ banners, photos = [] }: { banners: Banner[]; photos?: string[] }) {
  const { i18n } = useTranslation();
  const navigate = useNavigate();
  const [index, setIndex] = useState(0);
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (reduce || banners.length < 2) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % banners.length), 6000);
    return () => clearInterval(id);
  }, [banners.length, reduce]);
  if (!banners.length) return null;
  const b = banners[index % banners.length]!;
  const tone = market[BANNER_COLORS[index % BANNER_COLORS.length]!];
  const bg = tone.main;
  const fg = tone.ink;
  const title = i18n.language.startsWith('kn') && b.titleKn ? b.titleKn : b.title;
  // a different trio of product photos on every slide
  const slidePhotos = photos.length ? [0, 1, 2].map((k) => photos[(index * 3 + k) % photos.length]!).filter((v, i, a) => a.indexOf(v) === i) : [];

  return (
    <Box component="section" aria-roledescription="carousel" aria-label="Offers" className="relative">
      <Box sx={{ position: 'relative', overflow: 'hidden', borderRadius: 1, minHeight: { xs: 168, md: 236 }, bgcolor: bg, transition: 'background-color .4s ease' }}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={b.id}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.3 }}
            style={{ position: 'absolute', inset: 0 }}
          >
            <Box
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} / ${banners.length}`}
              onClick={() => b.linkUrl && navigate(b.linkUrl)}
              sx={{
                height: '100%',
                p: { xs: 2.5, md: 4 },
                color: fg,
                cursor: b.linkUrl ? 'pointer' : 'default',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'center',
                position: 'relative',
                backgroundImage: b.imageUrl
                  ? `linear-gradient(90deg, ${bg} 45%, transparent), url(${b.imageUrl})`
                  : `radial-gradient(circle at 82% 50%, rgba(255,255,255,0.18) 0 26%, transparent 26.5%), radial-gradient(circle at 98% 6%, rgba(244,185,38,0.35) 0 14%, transparent 14.5%), radial-gradient(circle at 60% 120%, rgba(255,255,255,0.10) 0 22%, transparent 22.5%)`,
                backgroundSize: 'cover',
                backgroundPosition: 'right center',
              }}
            >
              <Box sx={{ position: 'relative', zIndex: 1, maxWidth: { xs: '64%', md: '56%' } }}>
                <Box
                  component="span"
                  sx={{ display: 'inline-block', mb: 1, px: 1, py: 0.25, borderRadius: 1, bgcolor: market.turmeric.main, color: market.turmeric.ink, fontSize: 11, fontWeight: 800, letterSpacing: '0.04em', textTransform: 'uppercase' }}
                >
                  SANTHE
                </Box>
                <Typography sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: { xs: '1.3rem', md: '2.2rem' }, lineHeight: 1.1 }}>{title}</Typography>
                {b.subtitle && <Typography sx={{ mt: 0.75, opacity: 0.92, fontSize: { xs: 12.5, md: 15 } }}>{b.subtitle}</Typography>}
                {b.linkUrl && (
                  <Box
                    component="span"
                    sx={{ display: 'inline-flex', mt: 1.5, px: 1.5, py: 0.6, borderRadius: 1, bgcolor: '#fff', color: bg, fontWeight: 800, fontSize: { xs: 12, md: 14 } }}
                  >
                    {i18n.t('home.shopNow', { ns: 'customer' })}
                  </Box>
                )}
              </Box>
              {slidePhotos.length > 0 && (
                <Box aria-hidden sx={{ position: 'absolute', right: { xs: 10, md: 40 }, top: '50%', transform: 'translateY(-50%)', display: 'flex', alignItems: 'center' }}>
                  {slidePhotos.map((src, i) => (
                    <Box
                      key={src}
                      component="img"
                      src={src}
                      alt=""
                      sx={{
                        width: { xs: 62, sm: 96, md: 132 },
                        height: { xs: 62, sm: 96, md: 132 },
                        objectFit: 'cover',
                        borderRadius: 1,
                        border: '3px solid #fff',
                        bgcolor: '#fff',
                        boxShadow: '0 10px 24px rgba(0,0,0,0.22)',
                        ml: i === 0 ? 0 : { xs: -3, md: -5 },
                        transform: `rotate(${[-8, 4, -3][i]}deg) translateY(${[6, -10, 8][i]}px)`,
                        display: { xs: i === 2 ? 'none' : 'block', sm: 'block' },
                      }}
                    />
                  ))}
                </Box>
              )}
            </Box>
          </motion.div>
        </AnimatePresence>
      </Box>
      {banners.length > 1 && (
        <Box className="mt-2 flex justify-center gap-1.5">
          {banners.map((x, i) => (
            <Box
              key={x.id}
              component="button"
              aria-label={`Slide ${i + 1}`}
              aria-current={i === index}
              onClick={() => setIndex(i)}
              sx={{ width: i === index ? 22 : 8, height: 8, borderRadius: 1, border: 0, p: 0, cursor: 'pointer', bgcolor: i === index ? market[BANNER_COLORS[i % BANNER_COLORS.length]!].main : 'divider', transition: 'width .2s' }}
            />
          ))}
        </Box>
      )}
    </Box>
  );
}

/** Read-only review list. */
export function ReviewList({ reviews, emptyText }: { reviews: ReviewDTO[]; emptyText: string }) {
  if (!reviews.length) {
    return (
      <Typography variant="body2" color="text.secondary">
        {emptyText}
      </Typography>
    );
  }
  return (
    <Box className="flex flex-col gap-2.5">
      {reviews.map((r) => (
        <Box key={r.id}>
          <Box className="flex items-center gap-1.5">
            <Rating value={r.rating} readOnly size="small" />
            <Typography variant="body2" fontWeight={600}>
              {r.userName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {new Date(r.createdAt).toLocaleDateString('en-IN', { dateStyle: 'medium' })}
            </Typography>
          </Box>
          {r.comment && (
            <Typography variant="body2" sx={{ mt: 0.25 }}>
              {r.comment}
            </Typography>
          )}
        </Box>
      ))}
    </Box>
  );
}
