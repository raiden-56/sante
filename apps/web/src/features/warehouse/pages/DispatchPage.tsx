import { useState } from 'react';
import { Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS, formatINR } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCan } from '@/shared/components/Guards';
import { useToast } from '@/shared/components/Toast';
import { useWhDispatchQuery, useWhPaymentsQuery, useWhRequestRiderMutation } from '../api';
import type { DispatchOrder, PaymentRow } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { PaymentConfirmDialog } from '../components/PaymentConfirmDialog';

export function DispatchPage() {
  const { t } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const { data, isLoading, error, refetch } = useWhDispatchQuery({ warehouseId }, { pollingInterval: 20_000, refetchOnFocus: true });
  const waiting = data?.filter((o) => o.status === 'PACKED') ?? [];
  const assigned = data?.filter((o) => o.status === 'RIDER_ASSIGNED') ?? [];

  return (
    <Box>
      <PageHeader title={t('dispatch.title')} subtitle={t('dispatch.subtitle')} />
      {isLoading ? (
        <LoadingSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Box className="grid gap-4 lg:grid-cols-2">
          <Column title={`${t('dispatch.waitingForRider')} (${waiting.length})`} orders={waiting} />
          <Column title={`${t('dispatch.riderAssigned')} (${assigned.length})`} orders={assigned} />
        </Box>
      )}
      <PaymentsPanel />
    </Box>
  );
}

function Column({ title, orders }: { title: string; orders: DispatchOrder[] }) {
  const { t } = useTranslation('warehouse');
  return (
    <Box>
      <Typography variant="h4" sx={{ mb: 1 }}>
        {title}
      </Typography>
      {orders.length === 0 ? (
        <Card>
          <EmptyState title={t('dispatch.empty')} />
        </Card>
      ) : (
        <Stack spacing={1.5}>
          {orders.map((o) => (
            <DispatchCard key={o.id} order={o} />
          ))}
        </Stack>
      )}
    </Box>
  );
}

function DispatchCard({ order }: { order: DispatchOrder }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const [requestRider, { isLoading }] = useWhRequestRiderMutation();
  const a = order.assignment;
  const late = (order.waitingMinutes ?? 0) >= 10;

  return (
    <Card sx={{ borderLeft: 6, borderLeftColor: order.status === 'PACKED' ? (late ? 'error.main' : 'secondary.main') : 'primary.main' }}>
      <CardContent>
        <Box className="flex flex-wrap items-center justify-between gap-2">
          <Typography variant="h4" sx={{ fontFamily: 'monospace' }}>
            {order.orderNumber}
          </Typography>
          <StatusChip status={order.status} />
        </Box>
        <Typography variant="body2" sx={{ mt: 0.5 }}>
          {order.customerName} · {formatINR(order.totalPaise)} · {t('dispatch.distance', { km: order.distanceKm.toFixed(1) })}
        </Typography>
        <Box className="mt-1 flex flex-wrap gap-1">
          <StatusChip status={order.paymentStatus} />
          {order.waitingMinutes !== null && (
            <Chip size="small" color={late ? 'error' : 'default'} variant="outlined" label={t('dispatch.waiting', { min: order.waitingMinutes })} />
          )}
        </Box>
        {a && (
          <Box className="mt-2 flex flex-wrap items-center justify-between gap-2" sx={{ bgcolor: 'action.hover', borderRadius: 1, p: 1.5 }}>
            <Box className="flex items-center gap-1.5">
              <TwoWheelerOutlinedIcon color="primary" />
              <Box>
                <Typography fontWeight={600}>{a.status === 'ACCEPTED' ? t('dispatch.accepted', { name: a.riderName }) : t('dispatch.offered', { name: a.riderName })}</Typography>
                <Typography variant="caption" color="text.secondary">
                  {a.vehicleNumber}
                </Typography>
              </Box>
            </Box>
            {a.riderPhone && (
              <Button size="small" variant="outlined" startIcon={<PhoneOutlinedIcon />} href={`tel:${a.riderPhone}`}>
                {t('dispatch.call')}
              </Button>
            )}
          </Box>
        )}
        {order.status === 'PACKED' && (
          <Button
            fullWidth
            variant="contained"
            sx={{ mt: 1.5, minHeight: 52 }}
            disabled={isLoading}
            onClick={() =>
              requestRider({ orderId: order.id })
                .unwrap()
                .then((r) => toast(r.offered ? t('picking.riderRequested') : t('picking.noRider'), r.offered ? 'success' : 'warning'))
                .catch((err: unknown) => toast(errorMessage(err), 'error'))
            }
          >
            {t('dispatch.requestRider')}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

function PaymentsPanel() {
  const { t } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const { data, isLoading, error, refetch } = useWhPaymentsQuery({ warehouseId, page: 1, pageSize: 50 }, { pollingInterval: 30_000 });
  const [selected, setSelected] = useState<PaymentRow | null>(null);
  // Only roles holding payment:verify may confirm (the API enforces the same rule).
  const canVerify = useCan(PERMISSIONS.PAYMENT_VERIFY);

  return (
    <Box sx={{ mt: 4 }}>
      <Typography variant="h4" sx={{ mb: 1 }}>
        {t('dispatch.payments')}
      </Typography>
      {isLoading ? (
        <LoadingSkeleton count={2} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.data.length ? (
        <Card>
          <EmptyState title={t('dispatch.paymentsEmpty')} />
        </Card>
      ) : (
        <Box className="grid gap-2 md:grid-cols-2">
          {data.data.map((p) => (
            <Card key={p.orderId}>
              <CardContent className="flex flex-wrap items-center justify-between gap-2">
                <Box>
                  <Typography fontWeight={700} sx={{ fontFamily: 'monospace' }}>
                    {p.orderNumber}
                  </Typography>
                  <Typography variant="body2">
                    {p.customerName} · {formatINR(p.amountPaise)}
                  </Typography>
                  <Box className="mt-0.5 flex gap-1">
                    <StatusChip status={p.paymentStatus} />
                    <StatusChip status={p.status} />
                  </Box>
                  {p.customerReference && (
                    <Typography variant="caption" color="text.secondary">
                      {t('payment.customerRef', { ref: p.customerReference })}
                    </Typography>
                  )}
                </Box>
                {canVerify && (
                  <Button variant="contained" onClick={() => setSelected(p)} sx={{ minHeight: 48 }}>
                    {t('dispatch.confirmPayment')}
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </Box>
      )}
      <PaymentConfirmDialog payment={selected} onClose={() => setSelected(null)} />
    </Box>
  );
}
