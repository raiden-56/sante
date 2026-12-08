import { useState } from 'react';
import { Box, Chip, Drawer, IconButton, Pagination, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useWhMovementsQuery } from '../api';
import { useWarehouse } from '../WarehouseLayout';

/** Ledger history for one variant (or the whole warehouse when variantId is omitted). */
export function MovementsDrawer({ open, onClose, variantId, title }: { open: boolean; onClose: () => void; variantId?: string; title?: string }) {
  const { t, i18n } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [page, setPage] = useState(1);
  const { data, isLoading, error, refetch } = useWhMovementsQuery({ warehouseId, variantId, page, pageSize: 25 }, { skip: !open });

  return (
    <Drawer anchor="right" open={open} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 440 } } } }}>
      <Box className="flex items-center justify-between gap-2 p-3">
        <Box>
          <Typography variant="h4">{t('movements.title')}</Typography>
          {title && (
            <Typography variant="body2" color="text.secondary">
              {title}
            </Typography>
          )}
        </Box>
        <IconButton onClick={onClose} aria-label={t('common.close')}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box sx={{ px: 2, pb: 2 }}>
        {isLoading ? (
          <LoadingSkeleton />
        ) : error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : !data?.data.length ? (
          <EmptyState title={t('movements.empty')} />
        ) : (
          <Stack spacing={1}>
            {data.data.map((m) => (
              <Box key={m.id} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
                <Box className="flex items-center justify-between gap-2">
                  <Chip size="small" label={t(`movements.types.${m.type}`)} color={m.quantity > 0 ? 'success' : m.quantity < 0 ? 'warning' : 'default'} variant="outlined" />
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
                  {new Date(m.createdAt).toLocaleString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN')} · {t('movements.balance', { qty: m.balanceAfter })}
                  {m.actorName ? ` · ${m.actorName}` : ''}
                </Typography>
                {m.reason && (
                  <Typography variant="caption" component="div">
                    {m.reason}
                  </Typography>
                )}
              </Box>
            ))}
            {data.meta.totalPages > 1 && <Pagination count={data.meta.totalPages} page={page} onChange={(_, p) => setPage(p)} sx={{ alignSelf: 'center' }} />}
          </Stack>
        )}
      </Box>
    </Drawer>
  );
}
