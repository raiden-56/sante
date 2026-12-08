import { useEffect, useState } from 'react';
import {
  Avatar,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  List,
  ListItem,
  ListItemAvatar,
  ListItemText,
  Pagination,
  TextField,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useRetailerCatalogSearchQuery } from '../api';
import type { CatalogItemDTO } from '../types';
import { ListingDialog, type ListingTarget } from './ListingDialog';

/** Search the global catalogue and list a variant in this shop. */
export function CatalogAddDialog({ shopId, open, onClose }: { shopId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<ListingTarget | null>(null);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => setPage(1), [debounced]);

  const { data, isFetching, isLoading, error, refetch } = useRetailerCatalogSearchQuery({ shopId, q: debounced || undefined, page, pageSize: 15 }, { skip: !open });

  const pick = (c: CatalogItemDTO) =>
    setTarget({ variantId: c.variantId, productName: c.productName, variantLabel: c.variantLabel, mrpPaise: c.mrpPaise, pricePaise: c.basePricePaise, availableQty: 0, lowStockAt: 5, isListed: true });

  return (
    <>
      <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" fullScreen={fullScreen}>
        <DialogTitle>{t('catalogue.title')}</DialogTitle>
        <DialogContent>
          <TextField autoFocus label={t('catalogue.search')} helperText={t('catalogue.searchHint')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ mt: 1 }} />
          {isLoading && <LoadingSkeleton count={4} />}
          {error && <ErrorState error={error} onRetry={() => void refetch()} />}
          {data && data.data.length === 0 && <EmptyState title={t('catalogue.empty')} />}
          <List sx={{ opacity: isFetching ? 0.6 : 1 }}>
            {data?.data.map((c) => (
              <ListItem
                key={c.variantId}
                disableGutters
                secondaryAction={
                  c.listing ? (
                    <Chip size="small" color="success" variant="outlined" label={t('catalogue.listed')} />
                  ) : (
                    <Button size="small" variant="contained" onClick={() => pick(c)}>
                      {t('catalogue.add')}
                    </Button>
                  )
                }
              >
                <ListItemAvatar>
                  <Avatar variant="rounded" src={c.imageUrl ?? undefined} alt="">
                    {c.productName.slice(0, 1)}
                  </Avatar>
                </ListItemAvatar>
                <ListItemText
                  primary={c.productName}
                  secondary={`${c.variantLabel} · ${c.sku} · ${t('catalogue.mrp', { amount: formatINR(c.mrpPaise) })}${c.brandName ? ` · ${c.brandName}` : ''}`}
                  sx={{ pr: 11 }}
                  slotProps={{ primary: { sx: { wordBreak: 'break-word' } } }}
                />
              </ListItem>
            ))}
          </List>
          {data && data.meta.totalPages > 1 && (
            <Box className="flex justify-center">
              <Pagination count={data.meta.totalPages} page={page} onChange={(_, p) => setPage(p)} size="small" />
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('common.close')}</Button>
        </DialogActions>
      </Dialog>
      <ListingDialog shopId={shopId} mode="create" target={target} onClose={() => setTarget(null)} />
    </>
  );
}
