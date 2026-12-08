import { Box, Card, CardContent, Chip, Tooltip, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PAYMENT_STATUSES, PAYMENT_TYPES } from '@santhe/shared';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ErrorState, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCorePaymentSummaryQuery, useCorePaymentsQuery, type PaymentRow } from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { DateRangeBar, useDateRange } from '../components/core/DateRangeBar';
import { FilterSelect, SearchBox } from '../components/core/Filters';
import { SimpleTable } from '../components/core/Charts';
import { OrderDetailDrawer } from '../components/core/OrderDetailDrawer';
import { fmtDateTime, formatINR } from '../utils/format';

const KEYS = ['q', 'status', 'type', 'sourceType', 'shopId', 'warehouseId', 'mismatch'];

export default function PaymentsPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const { from, to } = useDateRange(30);
  const summary = useCorePaymentSummaryQuery({ from, to });
  const list = useCorePaymentsQuery({ ...lp.query(KEYS), from, to });
  const st = (s: string) => t(`status.${s}`, { ns: 'common' });
  const s = summary.data;

  const columns: Column<PaymentRow>[] = [
    {
      key: 'order',
      header: t('payments.order'),
      render: (p) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {p.orderNumber}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {p.customerName} · {fmtDateTime(p.createdAt)}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'source',
      header: t('payments.source'),
      hideOnMobile: true,
      render: (p) => (
        <Box>
          <Typography variant="body2">{p.sourceName}</Typography>
          <Typography variant="caption" color="text.secondary">
            {p.merchantName ?? t(`core.source.${p.sourceType}`)}
          </Typography>
        </Box>
      ),
    },
    { key: 'type', header: t('core.type'), render: (p) => t(`core.paymentType.${p.type}`) },
    { key: 'status', header: t('core.status'), render: (p) => <StatusChip status={p.status} /> },
    { key: 'amount', header: t('payments.amount'), align: 'right', render: (p) => formatINR(p.amountPaise) },
    {
      key: 'received',
      header: t('payments.received'),
      align: 'right',
      render: (p) => (
        <Box className="inline-flex items-center gap-1">
          {formatINR(p.receivedPaise)}
          {p.differencePaise !== 0 && p.receivedPaise > 0 && (
            <Chip size="small" color={p.differencePaise < 0 ? 'warning' : 'info'} variant="outlined" label={`${p.differencePaise > 0 ? '+' : '−'}${formatINR(Math.abs(p.differencePaise))}`} />
          )}
        </Box>
      ),
    },
    {
      key: 'customerRef',
      header: t('payments.customerRef'),
      hideOnMobile: true,
      render: (p) =>
        p.customerReference ? (
          <Tooltip title={t('payments.customerRefHint')}>
            <span>{p.customerReference}</span>
          </Tooltip>
        ) : (
          '–'
        ),
    },
    {
      key: 'verifiedBy',
      header: t('payments.lastAction'),
      hideOnMobile: true,
      render: (p) =>
        p.lastVerification ? (
          <Box>
            <Typography variant="body2">
              {t(`orderDetail.verification.${p.lastVerification.action}`)} · {p.lastVerification.actorName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {p.lastVerification.actorRole.replace(/_/g, ' ').toLowerCase()} · {fmtDateTime(p.lastVerification.at)}
              {p.lastVerification.transactionRef ? ` · ${p.lastVerification.transactionRef}` : ''}
            </Typography>
          </Box>
        ) : (
          '–'
        ),
    },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.payments')} subtitle={t('payments.subtitle')} actions={<DateRangeBar />} />
      {summary.error ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : (
        <Box className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          <DashboardCard label={t('payments.expected')} value={s ? formatINR(s.totals.amountPaise) : '–'} hint={s ? t('payments.countHint', { count: s.totals.count }) : undefined} loading={summary.isLoading} />
          <DashboardCard label={t('payments.receivedTotal')} value={s ? formatINR(s.totals.receivedPaise) : '–'} loading={summary.isLoading} tone="success" />
          <DashboardCard label={t('payments.outstanding')} value={s ? formatINR(s.totals.outstandingPaise) : '–'} loading={summary.isLoading} tone={s && s.totals.outstandingPaise > 0 ? 'warning' : 'default'} />
          <DashboardCard label={t('payments.codInHand')} value={s ? formatINR(s.codCashInHandTotalPaise) : '–'} hint={t('payments.codInHandHint')} loading={summary.isLoading} />
        </Box>
      )}

      {s && (
        <Box className="mb-4 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Card>
            <CardContent>
              <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
                {t('payments.byStatus')}
              </Typography>
              <SimpleTable
                head={[t('core.status'), t('payments.count'), t('payments.amount'), t('payments.received')]}
                rows={s.byStatus.map((r) => [<StatusChip key={r.status} status={r.status} />, r.count, formatINR(r.amountPaise), formatINR(r.receivedPaise)])}
              />
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
                {t('payments.bySource')}
              </Typography>
              <SimpleTable
                head={[t('payments.source'), t('payments.count'), t('payments.amount'), t('payments.received')]}
                rows={s.bySource.slice(0, 10).map((r) => [r.sourceName, r.count, formatINR(r.amountPaise), formatINR(r.receivedPaise)])}
              />
            </CardContent>
          </Card>
          <Card>
            <CardContent>
              <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
                {t('payments.codByRider')}
              </Typography>
              {s.codCashInHand.length === 0 ? (
                <Typography variant="body2" color="text.secondary">
                  {t('payments.noCash')}
                </Typography>
              ) : (
                <SimpleTable
                  head={[t('payments.rider'), t('payments.cash')]}
                  rows={s.codCashInHand.map((r) => [
                    <span key={r.partnerId}>
                      {r.name}
                      {r.phone ? (
                        <Typography component="span" variant="caption" color="text.secondary">
                          {' '}
                          · {r.phone}
                        </Typography>
                      ) : null}
                    </span>,
                    formatINR(r.cashInHandPaise),
                  ])}
                />
              )}
            </CardContent>
          </Card>
        </Box>
      )}

      <Typography variant="h4" component="h2" sx={{ mb: 1 }}>
        {t('payments.reconciliation')}
      </Typography>
      <DataTable
        columns={columns}
        rows={list.data?.data}
        rowKey={(p) => p.id}
        loading={list.isLoading || list.isFetching}
        error={list.error}
        onRetry={() => void list.refetch()}
        meta={list.data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(p) => lp.set({ order: p.orderId }, { resetPage: false, replace: false })}
        emptyTitle={t('payments.empty')}
        toolbar={
          <Box className="flex flex-wrap items-center gap-2">
            <SearchBox placeholder={t('payments.search')} />
            <FilterSelect label={t('core.status')} param="status" options={PAYMENT_STATUSES.map((v) => ({ value: v, label: st(v) }))} />
            <FilterSelect label={t('core.type')} param="type" options={PAYMENT_TYPES.map((v) => ({ value: v, label: t(`core.paymentType.${v}`) }))} />
            <FilterSelect
              label={t('payments.source')}
              param="sourceType"
              options={[
                { value: 'WAREHOUSE', label: t('core.source.WAREHOUSE') },
                { value: 'SHOP', label: t('core.source.SHOP') },
              ]}
            />
            <FilterSelect label={t('payments.mismatch')} param="mismatch" options={[{ value: 'true', label: t('payments.mismatchOnly') }]} />
          </Box>
        }
      />
      <OrderDetailDrawer orderId={lp.get('order')} onClose={() => lp.set({ order: undefined }, { resetPage: false, replace: false })} />
    </Box>
  );
}
