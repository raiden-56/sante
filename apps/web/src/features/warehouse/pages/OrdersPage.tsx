import { useEffect, useState } from 'react';
import { Box, Button, Divider, Drawer, IconButton, Stack, Tab, Tabs, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { OrderStatus, OrderSummaryDTO } from '@santhe/shared';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { Money } from '@/shared/components/Money';
import { StatusChip } from '@/shared/components/StatusChip';
import { useWhOrderCountsQuery, useWhOrderQuery, useWhOrdersQuery } from '../api';
import { useWarehouse } from '../WarehouseLayout';
import { fmtDate } from '../utils';
import { useDebounced } from './InventoryPage';

/** Board tabs → status filters (sent as a comma-separated `statuses` list). */
export const ORDER_TABS: Array<{ key: string; statuses: OrderStatus[] }> = [
  { key: 'active', statuses: ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'] },
  { key: 'new', statuses: ['PLACED'] },
  { key: 'picking', statuses: ['ACCEPTED', 'PREPARING'] },
  { key: 'packed', statuses: ['PACKED', 'RIDER_ASSIGNED'] },
  { key: 'out', statuses: ['PICKED_UP', 'OUT_FOR_DELIVERY'] },
  { key: 'delivered', statuses: ['DELIVERED'] },
  { key: 'cancelled', statuses: ['CANCELLED', 'REJECTED'] },
];

export function OrdersPage() {
  const { t, i18n } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [tab, setTab] = useState('active');
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [openId, setOpenId] = useState<string | null>(null);
  const statuses = ORDER_TABS.find((x) => x.key === tab)!.statuses;
  const { data, isFetching, error, refetch } = useWhOrdersQuery({ warehouseId, ...page, q: q || undefined, statuses: statuses.join(',') }, { pollingInterval: 60_000 });
  const { data: counts } = useWhOrderCountsQuery({ warehouseId });

  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [tab, q]);

  const count = (s: OrderStatus[]) => s.reduce((n, st) => n + (counts?.[st] ?? 0), 0);

  const columns: Column<OrderSummaryDTO>[] = [
    { key: 'order', header: t('orders.columns.order'), render: (o) => <Typography fontFamily="monospace" fontWeight={600}>{o.orderNumber}</Typography> },
    { key: 'status', header: t('common.status'), render: (o) => <StatusChip status={o.status} /> },
    { key: 'customer', header: t('orders.columns.customer'), render: (o) => o.customerName ?? '—', hideOnMobile: true },
    { key: 'placed', header: t('orders.columns.placed'), render: (o) => fmtDate(o.placedAt, i18n.language, true) },
    { key: 'items', header: t('orders.columns.items'), align: 'right', render: (o) => o.itemCount, hideOnMobile: true },
    { key: 'total', header: t('orders.columns.total'), align: 'right', render: (o) => <Money paise={o.totalPaise} variant="body2" /> },
    { key: 'payment', header: t('orders.columns.payment'), render: (o) => <StatusChip status={o.paymentStatus} />, hideOnMobile: true },
  ];

  return (
    <Box>
      <PageHeader title={t('orders.title')} subtitle={t('orders.subtitle')} />
      <Tabs value={tab} onChange={(_, v: string) => setTab(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 2 }}>
        {ORDER_TABS.map((x) => {
          const n = ['delivered', 'cancelled'].includes(x.key) ? 0 : count(x.statuses);
          return <Tab key={x.key} value={x.key} label={n ? `${t(`orders.tabs.${x.key}`)} (${n})` : t(`orders.tabs.${x.key}`)} />;
        })}
      </Tabs>
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(o) => o.id}
        loading={isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        onRowClick={(o) => setOpenId(o.id)}
        emptyTitle={t('orders.empty')}
        toolbar={<TextField size="small" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('orders.columns.order')} sx={{ maxWidth: 260 }} />}
      />
      <OrderDrawer orderId={openId} onClose={() => setOpenId(null)} />
    </Box>
  );
}

function OrderDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { t, i18n } = useTranslation('warehouse');
  const navigate = useNavigate();
  const { data: o, isLoading, error, refetch } = useWhOrderQuery(orderId ?? '', { skip: !orderId });

  return (
    <Drawer anchor="right" open={!!orderId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 } } } }}>
      <Box className="flex items-center justify-between gap-2 p-3">
        <Typography variant="h4">{t('orders.detail')}</Typography>
        <IconButton onClick={onClose} aria-label={t('common.close')}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box sx={{ px: 2, pb: 3 }}>
        {isLoading || !o ? (
          error ? (
            <ErrorState error={error} onRetry={() => void refetch()} />
          ) : (
            <LoadingSkeleton variant="detail" />
          )
        ) : (
          <Stack spacing={2}>
            <Box className="flex flex-wrap items-center gap-2">
              <Typography variant="h3" sx={{ fontFamily: 'monospace' }}>
                {o.orderNumber}
              </Typography>
              <StatusChip status={o.status} />
              <StatusChip status={o.paymentStatus} />
            </Box>
            {['PLACED', 'ACCEPTED', 'PREPARING'].includes(o.status) && (
              <Button variant="contained" onClick={() => navigate(`/warehouse/picking/${o.id}`)}>
                {t('orders.pickNow')}
              </Button>
            )}
            <Box>
              {o.items.map((i) => (
                <Box key={i.id} className="flex items-center justify-between gap-2 py-1" sx={{ opacity: i.isUnavailable ? 0.5 : 1 }}>
                  <Box>
                    <Typography variant="body2" fontWeight={600} sx={{ textDecoration: i.isUnavailable ? 'line-through' : 'none' }}>
                      {i.quantity} × {i.productName}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {i.variantLabel}
                      {i.binLocation ? ` · ${t('picking.bin')} ${i.binLocation}` : ''}
                      {i.barcode ? ` · ${i.barcode}` : ''}
                    </Typography>
                  </Box>
                  <Money paise={i.lineTotalPaise} variant="body2" />
                </Box>
              ))}
              <Divider sx={{ my: 1 }} />
              <Box className="flex justify-between">
                <Typography fontWeight={700}>{t('common.total')}</Typography>
                <Money paise={o.totalPaise} />
              </Box>
            </Box>
            <Box>
              <Typography variant="h6">{t('orders.address')}</Typography>
              <Typography variant="body2">
                {o.address.contactName} · {o.address.line1}
                {o.address.landmark ? `, ${o.address.landmark}` : ''}, {o.address.city} {o.address.pincode}
              </Typography>
              {o.deliveryInstructions && (
                <Typography variant="body2" color="text.secondary">
                  {t('orders.instructions')}: {o.deliveryInstructions}
                </Typography>
              )}
            </Box>
            {o.rider && (
              <Box>
                <Typography variant="h6">{t('orders.rider')}</Typography>
                <Typography variant="body2">
                  {o.rider.name} · {o.rider.vehicleNumber}
                  {o.rider.phone ? ` · ${o.rider.phone}` : ''}
                </Typography>
              </Box>
            )}
            <Box>
              <Typography variant="h6">{t('orders.timeline')}</Typography>
              {o.timeline.map((e, idx) => (
                <Box key={idx} className="flex items-center justify-between gap-2 py-0.5">
                  <StatusChip status={e.status} />
                  <Typography variant="caption" color="text.secondary">
                    {fmtDate(e.at, i18n.language, true)}
                    {e.note ? ` · ${e.note}` : ''}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Stack>
        )}
      </Box>
    </Drawer>
  );
}
