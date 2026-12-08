import { Box, ButtonBase, Card, Chip, Typography } from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useWhPickQueueQuery } from '../api';
import { useWarehouse } from '../WarehouseLayout';
import { minutesSince } from '../utils';

/** Pick queue: big cards, oldest first. Refreshes every 15 s and instantly on socket order events. */
export function PickingPage() {
  const { t } = useTranslation('warehouse');
  const navigate = useNavigate();
  const { warehouseId } = useWarehouse();
  const { data, isLoading, error, refetch } = useWhPickQueueQuery({ warehouseId }, { pollingInterval: 15_000, refetchOnFocus: true });

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto' }}>
      <PageHeader title={t('picking.title')} subtitle={t('picking.subtitle')} />
      {isLoading ? (
        <LoadingSkeleton count={5} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.length ? (
        <Card>
          <EmptyState title={t('picking.queueEmpty')} body={t('picking.queueEmptyBody')} />
        </Card>
      ) : (
        <Box className="flex flex-col gap-3">
          {data.map((o) => {
            const waited = minutesSince(o.placedAt);
            return (
              <Card key={o.id} sx={{ borderLeft: 6, borderLeftColor: o.status === 'PLACED' ? 'secondary.main' : o.status === 'PREPARING' ? 'primary.main' : 'info.main' }}>
                <ButtonBase
                  onClick={() => navigate(`/warehouse/picking/${o.id}`)}
                  sx={{ width: '100%', minHeight: 88, p: 2, justifyContent: 'space-between', textAlign: 'left', gap: 2 }}
                  aria-label={`${t('picking.open')} ${o.orderNumber}`}
                >
                  <Box sx={{ minWidth: 0 }}>
                    <Box className="flex flex-wrap items-center gap-2">
                      <Typography variant="h4" component="span" sx={{ fontFamily: 'monospace' }}>
                        {o.orderNumber}
                      </Typography>
                      <StatusChip status={o.status} />
                      <Chip size="small" label={o.paymentType === 'COD' ? t('picking.cod') : t('picking.upi')} variant="outlined" />
                    </Box>
                    <Typography sx={{ mt: 0.5 }}>
                      {t('picking.items', { count: o.itemCount, units: o.unitCount })} · {o.customerName} · {formatINR(o.totalPaise)}
                    </Typography>
                    <Typography variant="body2" color={waited >= 10 ? 'error.main' : 'text.secondary'} fontWeight={waited >= 10 ? 700 : 400}>
                      {t('picking.waiting', { min: waited })}
                    </Typography>
                  </Box>
                  <ChevronRightIcon fontSize="large" color="action" />
                </ButtonBase>
              </Card>
            );
          })}
        </Box>
      )}
    </Box>
  );
}
