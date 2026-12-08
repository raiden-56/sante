import { useMemo, useState } from 'react';
import { Link as RouterLink, useParams, useSearchParams } from 'react-router-dom';
import { Box, Breadcrumbs, Card, CardContent, Chip, Container, IconButton, Link, Rating, Stack, Typography } from '@mui/material';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderOutlinedIcon from '@mui/icons-material/FavoriteBorderOutlined';
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import { useTranslation } from 'react-i18next';
import { SHOP_CATEGORIES, type ShopCategory } from '@santhe/shared';
import { useAppSelector } from '@/app/store';
import { CategoryCard } from '@/shared/components/CategoryCard';
import { localName } from '@/shared/components/ProductCard';
import { tintFor } from '@/shared/components/ProductImage';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import { useCatalogCategoriesQuery, useCatalogShopQuery, useCatalogShopsQuery, useFavouriteShopsQuery, useSetFavouriteShopMutation } from '../api';
import { usePointArgs, useRequireSignIn } from '../hooks';
import { ProductGrid } from '../components/ProductGrid';
import { ReviewList, ShopCard } from '../components/CatalogBlocks';
import type { CategoryNode, Collection } from '../types';

export function CategoriesPage() {
  const { t } = useTranslation('customer');
  const { data, isLoading, error, refetch } = useCatalogCategoriesQuery();
  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      <PageHeader title={t('categories.title')} />
      {isLoading ? (
        <LoadingSkeleton count={6} />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data?.length ? (
        <EmptyState title={t('categories.empty')} />
      ) : (
        <Stack spacing={2}>
          {data.map((c) => (
            <Card key={c.id}>
              <CardContent>
                <CategoryCard category={c} variant="row" />
                {c.children.length > 0 && (
                  <Box className="mt-2 grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-8">
                    {c.children.map((ch) => (
                      <CategoryCard key={ch.id} category={ch} />
                    ))}
                  </Box>
                )}
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
    </Container>
  );
}

function findCategory(nodes: CategoryNode[] | undefined, slug: string): { node: CategoryNode; parent: CategoryNode | null } | null {
  for (const n of nodes ?? []) {
    if (n.slug === slug) return { node: n, parent: null };
    for (const c of n.children) if (c.slug === slug) return { node: c, parent: n };
  }
  return null;
}

export function CategoryPage() {
  const { slug = '' } = useParams();
  const { t, i18n } = useTranslation('customer');
  const cats = useCatalogCategoriesQuery();
  const found = findCategory(cats.data, slug);
  const scope = useMemo(() => ({ category: slug }), [slug]);
  const lang = i18n.language;
  const title = found ? localName(found.node.name, found.node.nameKn, lang) : slug.replace(/-/g, ' ');
  const siblings = found ? (found.parent ? found.parent.children : found.node.children) : [];

  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      <Breadcrumbs sx={{ mb: 1 }} aria-label="breadcrumb">
        <Link component={RouterLink} to="/categories" underline="hover" color="inherit">
          {t('categories.title')}
        </Link>
        {found?.parent && (
          <Link component={RouterLink} to={`/c/${found.parent.slug}`} underline="hover" color="inherit">
            {localName(found.parent.name, found.parent.nameKn, lang)}
          </Link>
        )}
        <Typography color="text.primary">{title}</Typography>
      </Breadcrumbs>
      {siblings.length > 0 && (
        <Box className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
          {found?.parent && <Chip component={RouterLink} to={`/c/${found.parent.slug}`} clickable label={t('shops.all')} variant="outlined" />}
          {siblings.map((c) => (
            <Chip key={c.id} component={RouterLink} to={`/c/${c.slug}`} clickable label={localName(c.name, c.nameKn, lang)} color={c.slug === slug ? 'primary' : 'default'} variant={c.slug === slug ? 'filled' : 'outlined'} />
          ))}
        </Box>
      )}
      <ProductGrid
        scope={scope}
        renderHeader={(total) => (
          <Box>
            <Typography variant="h2" component="h1">
              {title}
            </Typography>
            {total != null && (
              <Typography variant="body2" color="text.secondary">
                {t('listing.results', { count: total })}
              </Typography>
            )}
          </Box>
        )}
      />
    </Container>
  );
}

const COLLECTIONS: Collection[] = ['bestsellers', 'trending', 'local', 'festival', 'offers', 'warehouse'];

export function SearchPage() {
  const { t } = useTranslation('customer');
  const [params] = useSearchParams();
  const q = params.get('q')?.trim() || undefined;
  const collection = COLLECTIONS.includes(params.get('collection') as Collection) ? (params.get('collection') as Collection) : undefined;
  const scope = useMemo(() => ({ q, collection }), [q, collection]);
  const title = q ? t('search.resultsFor', { q }) : collection ? t(`listing.collection.${collection}`) : t('listing.allProducts');

  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      <ProductGrid
        scope={scope}
        renderHeader={(total) => (
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h2" component="h1" sx={{ wordBreak: 'break-word' }}>
              {title}
            </Typography>
            {total != null && (
              <Typography variant="body2" color="text.secondary">
                {t('listing.results', { count: total })}
              </Typography>
            )}
          </Box>
        )}
      />
    </Container>
  );
}

function useFavourites() {
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const point = usePointArgs();
  const toast = useToast();
  const requireSignIn = useRequireSignIn();
  const { t } = useTranslation('customer');
  const favs = useFavouriteShopsQuery(point, { skip: !signedIn });
  const [setFav] = useSetFavouriteShopMutation();
  const ids = useMemo(() => new Set((favs.data ?? []).map((s) => s.id)), [favs.data]);
  const toggle = async (shopId: string, next: boolean) => {
    if (!requireSignIn(t('product.signInToSave'))) return;
    try {
      await setFav({ shopId, favourite: next }).unwrap();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return { ids, toggle };
}

export function ShopsPage() {
  const { t } = useTranslation('customer');
  const point = usePointArgs();
  const [category, setCategory] = useState<ShopCategory | undefined>();
  const { data, isLoading, error, refetch } = useCatalogShopsQuery({ page: 1, pageSize: 60, category, ...point });
  const fav = useFavourites();

  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      <PageHeader title={t('shops.title')} subtitle={t('shops.subtitle')} />
      <Box className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
        <Chip label={t('shops.all')} clickable color={!category ? 'primary' : 'default'} variant={!category ? 'filled' : 'outlined'} onClick={() => setCategory(undefined)} />
        {SHOP_CATEGORIES.map((c) => (
          <Chip key={c} label={t(`shops.category.${c}`)} clickable color={category === c ? 'primary' : 'default'} variant={category === c ? 'filled' : 'outlined'} onClick={() => setCategory(c)} />
        ))}
      </Box>
      {isLoading ? (
        <LoadingSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data?.data.length ? (
        <EmptyState title={t('shops.empty')} body={t('shops.emptyBody')} icon={<StorefrontOutlinedIcon fontSize="inherit" />} />
      ) : (
        <Box className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {data.data.map((s) => (
            <ShopCard key={s.id} shop={s} favourite={fav.ids.has(s.id)} onToggleFavourite={() => void fav.toggle(s.id, !fav.ids.has(s.id))} />
          ))}
        </Box>
      )}
    </Container>
  );
}

export function ShopPage() {
  const { id = '' } = useParams();
  const { t, i18n } = useTranslation('customer');
  const point = usePointArgs();
  const { data, isLoading, error, refetch } = useCatalogShopQuery({ id, page: 1, pageSize: 1, ...point });
  const fav = useFavourites();
  const scope = useMemo(() => ({ shopId: id }), [id]);

  if (isLoading)
    return (
      <Container maxWidth="lg" sx={{ py: 2 }}>
        <LoadingSkeleton variant="detail" />
      </Container>
    );
  if (error || !data)
    return (
      <Container maxWidth="lg" sx={{ py: 2 }}>
        {error && (error as { status?: number }).status === 404 ? <EmptyState title={t('shops.notFound')} /> : <ErrorState error={error} onRetry={refetch} />}
      </Container>
    );

  const s = data.shop;
  const isFav = fav.ids.has(s.id) || (fav.ids.size === 0 && data.isFavourite);
  const tint = tintFor(s.category === 'FRUITS_VEGETABLES' ? 'fruits' : s.category === 'DAIRY' ? 'dairy' : 'staples');

  return (
    <Container maxWidth="lg" sx={{ py: 2 }} className="flex flex-col gap-4">
      <Card>
        <CardContent className="flex flex-wrap items-start gap-3">
          <Box sx={{ width: 72, height: 72, borderRadius: 1, bgcolor: tint.bg, color: tint.fg, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 36 }} aria-hidden>
            <StorefrontOutlinedIcon fontSize="inherit" />
          </Box>
          <Box sx={{ flex: 1, minWidth: 220 }}>
            <Typography variant="h2" component="h1">
              {localName(s.name, s.nameKn, i18n.language)}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t(`shops.category.${s.category}`)} · {s.addressLine}
            </Typography>
            <Box className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <Chip size="small" color={s.isOpen ? 'success' : 'default'} variant="outlined" label={s.isOpen ? t('shops.open') : t('shops.closed')} />
              <Chip size="small" icon={<ScheduleOutlinedIcon />} label={t('shops.hours', { from: s.openingTime, to: s.closingTime })} variant="outlined" />
              {s.distanceKm != null && <Chip size="small" label={t('units.km', { km: s.distanceKm.toFixed(1) })} variant="outlined" />}
              {s.isOpen && s.etaMinutes != null && <Chip size="small" icon={<BoltOutlinedIcon />} label={t('units.min', { min: s.etaMinutes })} />}
              {s.ratingCount > 0 && (
                <Box className="flex items-center gap-0.5">
                  <Rating value={s.rating} precision={0.1} readOnly size="small" />
                  <Typography variant="caption" color="text.secondary">
                    ({s.ratingCount})
                  </Typography>
                </Box>
              )}
            </Box>
            {s.description && (
              <Typography variant="body2" sx={{ mt: 1 }}>
                {s.description}
              </Typography>
            )}
          </Box>
          <IconButton
            onClick={() => void fav.toggle(s.id, !isFav)}
            aria-pressed={isFav}
            aria-label={isFav ? t('shops.unfavourite') : t('shops.favourite')}
            color={isFav ? 'secondary' : 'default'}
          >
            {isFav ? <FavoriteIcon /> : <FavoriteBorderOutlinedIcon />}
          </IconButton>
        </CardContent>
      </Card>

      {data.categories.length > 0 && (
        <Box className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {data.categories.map((c) => (
            <Chip key={c.id} label={localName(c.name, c.nameKn, i18n.language)} variant="outlined" component={RouterLink} to={`/c/${c.slug}`} clickable />
          ))}
        </Box>
      )}

      <ProductGrid
        scope={scope}
        renderHeader={(total) => (
          <Typography variant="h3" component="h2">
            {t('shops.products')}
            {total != null ? ` · ${total}` : ''}
          </Typography>
        )}
      />

      <Card>
        <CardContent>
          <Typography variant="h3" component="h2" sx={{ mb: 1.5 }}>
            {t('shops.reviews')}
          </Typography>
          <ReviewList reviews={data.reviews} emptyText={t('product.noReviews')} />
        </CardContent>
      </Card>
    </Container>
  );
}
