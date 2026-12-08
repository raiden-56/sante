import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Badge,
  Box,
  Button,
  CircularProgress,
  Divider,
  Drawer,
  FormControl,
  FormControlLabel,
  IconButton,
  InputLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Select,
  Slider,
  Switch,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import CloseIcon from '@mui/icons-material/Close';
import SearchOffOutlinedIcon from '@mui/icons-material/SearchOffOutlined';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useCatalogBrandsQuery, useCatalogProductsQuery } from '../api';
import { usePointArgs } from '../hooks';
import type { CatalogSort, Collection, ProductListArgs } from '../types';
import { ConnectedProductCard } from './CatalogBlocks';

const PAGE_SIZE = 24;
const SORTS: CatalogSort[] = ['relevance', 'price_asc', 'price_desc', 'rating', 'distance', 'discount', 'newest'];
const PRICE_MAX_RS = 1000;
const DISTANCES = [1, 2, 3, 5, 8];

/** Filter + sort state kept in the URL (shareable, back-button friendly). Prices are rupees in the URL. */
export interface ListingFilters {
  sort: CatalogSort;
  minRs?: number;
  maxRs?: number;
  inStock: boolean;
  maxKm?: number;
  source?: 'WAREHOUSE' | 'SHOP';
  brand?: string;
}

const num = (v: string | null) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);

export function useListingFilters(): [ListingFilters, (next: Partial<ListingFilters>) => void, () => void] {
  const [params, setParams] = useSearchParams();
  const filters: ListingFilters = {
    sort: (SORTS as string[]).includes(params.get('sort') ?? '') ? (params.get('sort') as CatalogSort) : 'relevance',
    minRs: num(params.get('min')),
    maxRs: num(params.get('max')),
    inStock: params.get('stock') === '1',
    maxKm: num(params.get('km')),
    source: params.get('source') === 'WAREHOUSE' || params.get('source') === 'SHOP' ? (params.get('source') as 'WAREHOUSE' | 'SHOP') : undefined,
    brand: params.get('brand') ?? undefined,
  };
  const update = (next: Partial<ListingFilters>) => {
    const merged = { ...filters, ...next };
    const p = new URLSearchParams(params);
    const set = (k: string, v: string | undefined) => (v ? p.set(k, v) : p.delete(k));
    set('sort', merged.sort === 'relevance' ? undefined : merged.sort);
    set('min', merged.minRs ? String(merged.minRs) : undefined);
    set('max', merged.maxRs != null && merged.maxRs < PRICE_MAX_RS ? String(merged.maxRs) : undefined);
    set('stock', merged.inStock ? '1' : undefined);
    set('km', merged.maxKm ? String(merged.maxKm) : undefined);
    set('source', merged.source);
    set('brand', merged.brand);
    setParams(p, { replace: true });
  };
  const reset = () => {
    const p = new URLSearchParams();
    for (const k of ['q', 'collection']) {
      const v = params.get(k);
      if (v) p.set(k, v);
    }
    setParams(p, { replace: true });
  };
  return [filters, update, reset];
}

export function activeFilterCount(f: ListingFilters) {
  return [f.minRs, f.maxRs, f.inStock || undefined, f.maxKm, f.source, f.brand].filter((v) => v != null).length;
}

/** Filter drawer: price range, in stock, distance, delivered by, brand and sort. */
export function FilterDrawer({ open, onClose, filters, onApply, onReset, hasPoint, hideBrand }: {
  open: boolean;
  onClose: () => void;
  filters: ListingFilters;
  onApply: (f: Partial<ListingFilters>) => void;
  onReset: () => void;
  hasPoint: boolean;
  hideBrand?: boolean;
}) {
  const { t } = useTranslation('customer');
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('sm'));
  const brands = useCatalogBrandsQuery(undefined, { skip: !open || hideBrand });
  const [draft, setDraft] = useState(filters);
  useEffect(() => {
    if (open) setDraft(filters);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const range: [number, number] = [draft.minRs ?? 0, draft.maxRs ?? PRICE_MAX_RS];

  return (
    <Drawer
      anchor={mobile ? 'bottom' : 'right'}
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: mobile ? '100%' : 380, maxHeight: mobile ? '88vh' : undefined, borderTopLeftRadius: mobile ? 20 : 0, borderTopRightRadius: mobile ? 20 : 0 } } }}
    >
      <Box className="flex items-center justify-between px-4 pt-3 pb-1">
        <Typography variant="h3" component="h2">
          {t('filters.title')}
        </Typography>
        <IconButton onClick={onClose} aria-label={t('actions.close', { ns: 'common' })}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box className="flex flex-col gap-3 overflow-y-auto px-4 pb-4">
        <FormControl fullWidth size="small">
          <InputLabel id="sort-label">{t('filters.sort')}</InputLabel>
          <Select labelId="sort-label" label={t('filters.sort')} value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value as CatalogSort })}>
            {SORTS.filter((s) => s !== 'distance' || hasPoint).map((s) => (
              <MenuItem key={s} value={s}>
                {t(`filters.sortOptions.${s}`)}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <Box>
          <Typography variant="body2" fontWeight={600} id="price-label">
            {t('filters.price')}: ₹{range[0]} – ₹{range[1]}
            {range[1] >= PRICE_MAX_RS ? '+' : ''}
          </Typography>
          <Slider
            value={range}
            min={0}
            max={PRICE_MAX_RS}
            step={10}
            onChange={(_, v) => {
              const [a, b] = v as number[];
              setDraft({ ...draft, minRs: a || undefined, maxRs: b! >= PRICE_MAX_RS ? undefined : b });
            }}
            getAriaLabel={(i) => (i === 0 ? 'Minimum price' : 'Maximum price')}
            aria-labelledby="price-label"
            sx={{ mx: 1, width: 'calc(100% - 16px)' }}
          />
        </Box>

        <FormControlLabel control={<Switch checked={draft.inStock} onChange={(e) => setDraft({ ...draft, inStock: e.target.checked })} />} label={t('filters.inStock')} />

        <Box>
          <Typography variant="body2" fontWeight={600}>
            {t('filters.source')}
          </Typography>
          <RadioGroup row value={draft.source ?? ''} onChange={(e) => setDraft({ ...draft, source: (e.target.value || undefined) as ListingFilters['source'] })}>
            <FormControlLabel value="" control={<Radio size="small" />} label={t('filters.allSources')} />
            <FormControlLabel value="WAREHOUSE" control={<Radio size="small" />} label={t('filters.warehouse')} />
            <FormControlLabel value="SHOP" control={<Radio size="small" />} label={t('filters.shop')} />
          </RadioGroup>
        </Box>

        <Box>
          <Typography variant="body2" fontWeight={600}>
            {t('filters.distance')}
          </Typography>
          {hasPoint ? (
            <RadioGroup row value={draft.maxKm ?? ''} onChange={(e) => setDraft({ ...draft, maxKm: e.target.value ? Number(e.target.value) : undefined })}>
              <FormControlLabel value="" control={<Radio size="small" />} label={t('filters.anyDistance')} />
              {DISTANCES.map((d) => (
                <FormControlLabel key={d} value={d} control={<Radio size="small" />} label={t('filters.withinKm', { km: d })} />
              ))}
            </RadioGroup>
          ) : (
            <Typography variant="caption" color="text.secondary">
              {t('filters.needsLocation')}
            </Typography>
          )}
        </Box>

        {!hideBrand && (
          <FormControl fullWidth size="small">
            <InputLabel id="brand-label">{t('filters.brand')}</InputLabel>
            <Select labelId="brand-label" label={t('filters.brand')} value={draft.brand ?? ''} onChange={(e) => setDraft({ ...draft, brand: e.target.value || undefined })}>
              <MenuItem value="">{t('filters.anyBrand')}</MenuItem>
              {brands.data?.map((b) => (
                <MenuItem key={b.slug} value={b.slug}>
                  {b.name}
                  {b.isLocal ? ' · Gadag' : ''}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        )}
      </Box>
      <Divider />
      <Box className="flex gap-2 p-3 safe-bottom">
        <Button
          onClick={() => {
            onReset();
            onClose();
          }}
          sx={{ flex: 1 }}
        >
          {t('filters.reset')}
        </Button>
        <Button
          variant="contained"
          onClick={() => {
            onApply(draft);
            onClose();
          }}
          sx={{ flex: 2 }}
        >
          {t('filters.apply')}
        </Button>
      </Box>
    </Drawer>
  );
}

function Chunk({ args, page }: { args: Omit<ProductListArgs, 'page' | 'pageSize'>; page: number }) {
  const { data } = useCatalogProductsQuery({ ...args, page, pageSize: PAGE_SIZE });
  return <>{data?.data.map((p) => <ConnectedProductCard key={p.id} product={p} />)}</>;
}

export interface ProductGridProps {
  /** Fixed scope (category, q, collection, shopId…). Filters from the URL are merged in. */
  scope: { q?: string; category?: string; collection?: Collection; shopId?: string; brand?: string };
  /** Header slot on the left of the filter button (title, count). */
  renderHeader?: (total: number | undefined) => ReactNode;
  hideBrandFilter?: boolean;
}

/** Product listing shared by category, search and shop pages: URL-synced filters + "load more". */
export function ProductGrid({ scope, renderHeader, hideBrandFilter }: ProductGridProps) {
  const { t } = useTranslation('customer');
  const point = usePointArgs();
  const [filters, update, reset] = useListingFilters();
  const [drawer, setDrawer] = useState(false);
  const [pages, setPages] = useState(1);

  const args = useMemo(
    () => ({
      ...scope,
      ...point,
      brand: filters.brand ?? scope.brand,
      sort: filters.sort,
      minPrice: filters.minRs != null ? filters.minRs * 100 : undefined,
      maxPrice: filters.maxRs != null ? filters.maxRs * 100 : undefined,
      inStock: filters.inStock || undefined,
      maxDistanceKm: point.lat != null ? filters.maxKm : undefined,
      source: filters.source,
    }),
    [scope, point, filters.brand, filters.sort, filters.minRs, filters.maxRs, filters.inStock, filters.maxKm, filters.source],
  );
  const key = JSON.stringify(args);
  useEffect(() => setPages(1), [key]);

  const first = useCatalogProductsQuery({ ...args, page: 1, pageSize: PAGE_SIZE });
  const last = useCatalogProductsQuery({ ...args, page: pages, pageSize: PAGE_SIZE }, { skip: pages === 1 });
  const total = first.data?.meta.total;
  const totalPages = first.data?.meta.totalPages ?? 1;
  const count = activeFilterCount(filters);

  return (
    <Box>
      <Box className="mb-3 flex items-center justify-between gap-2">
        <Box sx={{ minWidth: 0 }}>{renderHeader?.(total)}</Box>
        <Badge badgeContent={count} color="secondary">
          <Button variant="outlined" startIcon={<TuneOutlinedIcon />} onClick={() => setDrawer(true)}>
            {t('filters.show')}
          </Button>
        </Badge>
      </Box>

      {first.isLoading ? (
        <LoadingSkeleton variant="cards" count={10} />
      ) : first.error ? (
        <ErrorState error={first.error} onRetry={first.refetch} />
      ) : !first.data?.data.length ? (
        <EmptyState
          title={t('listing.empty')}
          body={t('listing.emptyBody')}
          icon={<SearchOffOutlinedIcon fontSize="inherit" />}
          action={
            count > 0 ? (
              <Button variant="outlined" onClick={reset}>
                {t('filters.reset')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          <Box className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5" sx={{ opacity: first.isFetching && !first.isLoading ? 0.6 : 1, transition: 'opacity .2s' }}>
            {Array.from({ length: pages }, (_, i) => (
              <Chunk key={i} args={args} page={i + 1} />
            ))}
          </Box>
          {(pages < totalPages || last.isFetching) && (
            <Box className="mt-4 flex justify-center">
              <Button variant="outlined" size="large" onClick={() => setPages((p) => p + 1)} disabled={last.isFetching} startIcon={last.isFetching ? <CircularProgress size={16} /> : undefined}>
                {t('listing.loadMore')}
              </Button>
            </Box>
          )}
        </>
      )}

      <FilterDrawer open={drawer} onClose={() => setDrawer(false)} filters={filters} onApply={update} onReset={reset} hasPoint={point.lat != null} hideBrand={hideBrandFilter} />
    </Box>
  );
}
