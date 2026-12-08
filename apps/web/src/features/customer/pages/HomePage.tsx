import { useMemo, type ReactElement } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Container, Skeleton, Stack, Typography } from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import LocalShippingOutlinedIcon from '@mui/icons-material/LocalShippingOutlined';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import GrassOutlinedIcon from '@mui/icons-material/GrassOutlined';
import LocalFloristOutlinedIcon from '@mui/icons-material/LocalFloristOutlined';
import FavoriteBorderOutlinedIcon from '@mui/icons-material/FavoriteBorderOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { market, type MarketColor } from '@/app/market';
import { CategoryCard } from '@/shared/components/CategoryCard';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useCatalogHomeQuery } from '../api';
import { useDeliveryPoint, usePointArgs } from '../hooks';
import { useLocationDialog } from '../components/LocationDialog';
import { ProductRail, PromiseStrip, PromoCarousel, SectionHeader, ShopCard, SpotlightTile } from '../components/CatalogBlocks';
import type { CatalogCard } from '../types';

const VIEW_ALL: Record<string, string> = {
  bestsellers: '/search?collection=bestsellers',
  trending: '/search?collection=trending',
  localSpecials: '/search?collection=local',
  festival: '/search?collection=festival',
  offers: '/search?collection=offers',
  warehouse: '/search?collection=warehouse',
};

/** Which shelves sit on a coloured band, and in which market colour. */
const SECTION_STYLE: Record<string, { tone: MarketColor; sub: string; icon: ReactElement }> = {
  offers: { tone: 'chilli', sub: 'home.offersSub', icon: <LocalOfferOutlinedIcon sx={{ color: market.chilli.main }} /> },
  localSpecials: { tone: 'leaf', sub: 'home.localSub', icon: <FavoriteBorderOutlinedIcon sx={{ color: market.leaf.main }} /> },
  festival: { tone: 'mango', sub: 'home.festivalSub', icon: <LocalFloristOutlinedIcon sx={{ color: market.mango.main }} /> },
  warehouse: { tone: 'forest', sub: 'home.storeSub', icon: <WarehouseOutlinedIcon sx={{ color: market.turmeric.main }} /> },
};

/** Distinct product photos from the home shelves, optionally limited to some categories. */
function photosFrom(items: CatalogCard[], match?: RegExp, limit = 9): string[] {
  const out: string[] = [];
  for (const p of items) {
    if (!p.imageUrl || out.includes(p.imageUrl)) continue;
    if (match && !match.test(p.categorySlug)) continue;
    out.push(p.imageUrl);
    if (out.length >= limit) break;
  }
  return out;
}

export function HomePage() {
  const { t, i18n } = useTranslation('customer');
  const point = usePointArgs();
  const { serviceability } = useDeliveryPoint();
  const { openLocation } = useLocationDialog();
  const { data, isLoading, error, refetch } = useCatalogHomeQuery(point);
  const kn = i18n.language.startsWith('kn');

  const allItems = useMemo(() => data?.sections.flatMap((s) => s.items) ?? [], [data]);
  const photos = useMemo(
    () => ({
      hero: photosFrom(allItems),
      veg: photosFrom(allItems, /vegetable|fruit/, 3),
      local: photosFrom(data?.sections.find((s) => s.key === 'localSpecials')?.items ?? [], undefined, 3),
      fest: photosFrom(data?.sections.find((s) => s.key === 'festival')?.items ?? allItems.filter((p) => /festive/.test(p.categorySlug)), undefined, 3),
    }),
    [allItems, data],
  );

  const eta = serviceability?.etaMinutes;
  const freeAbove = serviceability?.zone?.freeDeliveryAbovePaise;
  const promises = [
    { key: 'eta', label: eta != null ? t('home.promiseEta', { min: eta }) : t('home.promiseFast'), color: 'turmeric' as const, icon: <BoltOutlinedIcon /> },
    ...(freeAbove ? [{ key: 'free', label: t('home.promiseFree', { amount: formatINR(freeAbove) }), color: 'leaf' as const, icon: <LocalShippingOutlinedIcon /> }] : []),
    { key: 'pay', label: t('home.promisePay'), color: 'teal' as const, icon: <QrCode2OutlinedIcon /> },
    { key: 'local', label: t('home.promiseLocal'), color: 'mango' as const, icon: <VerifiedOutlinedIcon /> },
  ];

  return (
    <Container maxWidth="lg" sx={{ py: 2 }} className="flex flex-col gap-6">
      {point.lat == null && (
        <Box
          sx={{
            borderRadius: 1,
            p: { xs: 2, sm: 2.5 },
            bgcolor: market.mango.main,
            color: '#fff',
            backgroundImage: 'radial-gradient(circle at 92% 20%, rgba(255,255,255,0.2) 0 18%, transparent 18.5%)',
          }}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <Box>
            <Typography variant="h3" component="h2" sx={{ color: 'inherit' }}>
              {t('home.noLocationTitle')}
            </Typography>
            <Typography variant="body2" sx={{ opacity: 0.92 }}>
              {t('home.noLocationBody')}
            </Typography>
          </Box>
          <Button
            variant="contained"
            startIcon={<PlaceOutlinedIcon />}
            onClick={openLocation}
            sx={{ bgcolor: '#fff', color: market.mango.main, fontWeight: 800, '&:hover': { bgcolor: '#FFF3E6' } }}
          >
            {t('location.choose')}
          </Button>
        </Box>
      )}

      {isLoading ? (
        <Stack spacing={3}>
          <Skeleton variant="rounded" height={200} sx={{ borderRadius: 1 }} />
          <LoadingSkeleton variant="cards" count={5} />
          <LoadingSkeleton variant="cards" count={5} />
        </Stack>
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : data ? (
        <>
          <Box className="flex flex-col gap-3">
            <PromoCarousel banners={data.banners} photos={photos.hero} />
            <PromiseStrip items={promises} />
          </Box>

          <Box className="grid grid-cols-3 gap-2 sm:gap-3">
            <SpotlightTile
              title={t('home.spotVegTitle')}
              subtitle={t('home.spotVegBody')}
              href="/c/fruits-vegetables"
              color="leaf"
              photos={photos.veg}
              icon={<GrassOutlinedIcon fontSize="inherit" />}
            />
            <SpotlightTile
              title={t('home.spotLocalTitle')}
              subtitle={t('home.spotLocalBody')}
              href={VIEW_ALL.localSpecials!}
              color="mango"
              photos={photos.local}
              icon={<FavoriteBorderOutlinedIcon fontSize="inherit" />}
            />
            <SpotlightTile
              title={t('home.spotFestTitle')}
              subtitle={t('home.spotFestBody')}
              href={VIEW_ALL.festival!}
              color="chilli"
              photos={photos.fest}
              icon={<LocalFloristOutlinedIcon fontSize="inherit" />}
            />
          </Box>

          {data.categories.length > 0 && (
            <Box component="section" aria-label={t('home.categories')}>
              <SectionHeader
                title={t('home.categories')}
                accent="turmeric"
                action={
                  <Button component={RouterLink} to="/categories" size="small" sx={{ fontWeight: 700 }}>
                    {t('actions.viewAll', { ns: 'common' })}
                  </Button>
                }
              />
              <Box className="grid grid-cols-4 gap-x-2 gap-y-3 sm:grid-cols-6 lg:grid-cols-8">
                {data.categories.map((c) => (
                  <CategoryCard key={c.id} category={c} />
                ))}
              </Box>
            </Box>
          )}

          {point.lat != null && data.sections.length === 0 && data.nearbyShops.length === 0 && (
            <EmptyState title={t('home.empty')} body={t('home.emptyBody')} action={<Button onClick={openLocation}>{t('location.change')}</Button>} />
          )}

          {data.sections.map((s) => {
            const style = SECTION_STYLE[s.key];
            return (
              <ProductRail
                key={s.key}
                title={kn ? s.titleKn : s.title}
                subtitle={style ? t(style.sub) : undefined}
                items={s.items}
                viewAllHref={VIEW_ALL[s.key]}
                tone={style?.tone}
                icon={style?.icon}
              />
            );
          })}

          {data.nearbyShops.length > 0 && (
            <Box component="section" aria-label={t('home.shopsNear')}>
              <SectionHeader
                accent="mango"
                title={
                  <span className="inline-flex items-center gap-2">
                    <StorefrontOutlinedIcon sx={{ color: market.mango.main }} /> {t('home.shopsNear')}
                  </span>
                }
                action={
                  <Button component={RouterLink} to="/shops" size="small" sx={{ fontWeight: 700 }}>
                    {t('home.shopsAll')}
                  </Button>
                }
              />
              <Box className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                {data.nearbyShops.map((s) => (
                  <ShopCard key={s.id} shop={s} />
                ))}
              </Box>
            </Box>
          )}
        </>
      ) : null}
    </Container>
  );
}
