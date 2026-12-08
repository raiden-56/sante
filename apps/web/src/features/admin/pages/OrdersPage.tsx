import { Box, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ORDER_STATUSES, PAYMENT_STATUSES, PAYMENT_TYPES } from '@santhe/shared';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCoreOrdersQuery, type AdminOrderRow } from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { DateRangeBar } from '../components/core/DateRangeBar';
import { FilterSelect, MultiFilterSelect, SearchBox } from '../components/core/Filters';
import { OrderDetailDrawer } from '../components/core/OrderDetailDrawer';
import { ORDER_FILTER_KEYS } from '../components/core/helpers';
import { fmtDateTime, formatINR } from '../utils/format';

export default function OrdersPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const { data, isLoading, isFetching, error, refetch } = useCoreOrdersQuery(lp.query(ORDER_FILTER_KEYS));
  const openId = lp.get('order');
  const st = (s: string) => t(`status.${s}`, { ns: 'common' });

  const columns: Column<AdminOrderRow>[] = [
    {
      key: 'orderNumber',
      header: t('orders.number'),
      render: (o) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {o.orderNumber}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {fmtDateTime(o.placedAt)}
          </Typography>
        </Box>
      ),
    },
    { key: 'customer', header: t('orders.customer'), render: (o) => o.customerName ?? '–' },
    {
      key: 'source',
      header: t('orders.source'),
      hideOnMobile: true,
      render: (o) => (
        <Box>
          <Typography variant="body2">{o.sourceName}</Typography>
          <Typography variant="caption" color="text.secondary">
            {t(`core.source.${o.sourceType}`)} · {o.zoneName}
          </Typography>
        </Box>
      ),
    },
    { key: 'status', header: t('core.status'), render: (o) => <StatusChip status={o.status} /> },
    {
      key: 'payment',
      header: t('orders.payment'),
      render: (o) => (
        <Box className="flex flex-wrap items-center justify-end gap-1 sm:justify-start">
          <StatusChip status={o.paymentStatus} />
          <Typography variant="caption" color="text.secondary">
            {t(`core.paymentType.${o.paymentType}`)}
          </Typography>
        </Box>
      ),
    },
    { key: 'rider', header: t('orders.rider'), hideOnMobile: true, render: (o) => o.riderName ?? '–' },
    { key: 'items', header: t('orders.items'), align: 'right', hideOnMobile: true, render: (o) => o.itemCount },
    { key: 'total', header: t('orders.total'), align: 'right', render: (o) => <strong>{formatINR(o.totalPaise)}</strong> },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.orders')} subtitle={t('orders.subtitle')} />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(o) => o.id}
        loading={isLoading || isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(o) => lp.set({ order: o.id }, { resetPage: false, replace: false })}
        emptyTitle={t('orders.empty')}
        emptyBody={t('orders.emptyBody')}
        toolbar={
          <Box className="flex w-full flex-col gap-2">
            <Box className="flex flex-wrap items-center gap-2">
              <SearchBox placeholder={t('orders.search')} />
              <MultiFilterSelect label={t('core.status')} param="status" options={ORDER_STATUSES.map((s) => ({ value: s, label: st(s) }))} />
              <FilterSelect
                label={t('orders.source')}
                param="sourceType"
                options={[
                  { value: 'WAREHOUSE', label: t('core.source.WAREHOUSE') },
                  { value: 'SHOP', label: t('core.source.SHOP') },
                ]}
              />
              <MultiFilterSelect label={t('orders.paymentStatus')} param="paymentStatus" options={PAYMENT_STATUSES.map((s) => ({ value: s, label: st(s) }))} />
              <FilterSelect label={t('orders.paymentType')} param="paymentType" options={PAYMENT_TYPES.map((s) => ({ value: s, label: t(`core.paymentType.${s}`) }))} />
            </Box>
            <DateRangeBar optional />
          </Box>
        }
      />
      <OrderDetailDrawer orderId={openId} onClose={() => lp.set({ order: undefined }, { resetPage: false, replace: false })} />
    </Box>
  );
}
