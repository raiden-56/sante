import { useEffect, useState } from 'react';
import { Box, Button, Chip, Divider, Drawer, IconButton, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useRetailerMovementsQuery } from '../api';
import type { MovementDTO } from '../types';

/** Stock ledger for one item (or the whole shop when variantId is undefined). */
export function MovementsDrawer({
  shopId,
  open,
  variantId,
  title,
  onClose,
}: {
  shopId: string;
  open: boolean;
  variantId?: string;
  title?: string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('retailer');
  const [pageSize, setPageSize] = useState(20);
  useEffect(() => setPageSize(20), [variantId, open]);
  const { data, isLoading, isFetching, error, refetch } = useRetailerMovementsQuery({ shopId, variantId, page: 1, pageSize }, { skip: !open });
  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

  return (
    <Drawer anchor="right" open={open} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 440 } } } }}>
      <Box className="flex items-center justify-between gap-2 px-4 py-3" sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4">{t('movements.title')}</Typography>
          {title && (
            <Typography variant="body2" color="text.secondary" noWrap>
              {title}
            </Typography>
          )}
        </Box>
        <IconButton onClick={onClose} aria-label={t('common.close')}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box sx={{ p: 2, overflowY: 'auto' }}>
        {isLoading && <LoadingSkeleton count={5} />}
        {error && <ErrorState error={error} onRetry={() => void refetch()} />}
        {data && data.data.length === 0 && <EmptyState title={t('movements.empty')} />}
        <Stack divider={<Divider flexItem />}>
          {data?.data.map((m: MovementDTO) => (
            <Box key={m.id} sx={{ py: 1.25 }}>
              <Box className="flex items-center justify-between gap-2">
                <Chip size="small" variant="outlined" label={t(`movements.types.${m.type}`)} />
                <Typography fontWeight={700} color={m.quantity > 0 ? 'success.main' : m.quantity < 0 ? 'error.main' : 'text.secondary'}>
                  {m.quantity > 0 ? `+${m.quantity}` : m.quantity}
                </Typography>
              </Box>
              {!variantId && (
                <Typography variant="body2" sx={{ mt: 0.5 }}>
                  {m.productName} · {m.variantLabel}
                </Typography>
              )}
              <Typography variant="caption" color="text.secondary" component="div">
                {time(m.createdAt)} · {t('movements.balance', { count: m.balanceAfter })}
                {m.actorName ? ` · ${m.actorName}` : ''}
              </Typography>
              {m.reason && (
                <Typography variant="caption" component="div">
                  {m.reason}
                </Typography>
              )}
            </Box>
          ))}
        </Stack>
        {data && data.meta.total > data.data.length && (
          <Button fullWidth onClick={() => setPageSize((s) => Math.min(100, s + 20))} disabled={isFetching || pageSize >= 100} sx={{ mt: 1 }}>
            {t('movements.loadMore')}
          </Button>
        )}
      </Box>
    </Drawer>
  );
}
