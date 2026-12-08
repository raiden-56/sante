import { useState } from 'react';
import { Box, Button, Card, CardContent, TextField, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ErrorState, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useRetailerEarningsQuery, useRetailerSettlementsQuery } from '../api';
import { useCurrentShop } from '../hooks/useCurrentShop';
import type { SettlementDTO } from '../types';
import { dateInputValue, rangeToApi } from '../utils';

export function EarningsPage() {
  const { t, i18n } = useTranslation('retailer');
  const theme = useTheme();
  const { shopId } = useCurrentShop();
  const today = new Date();
  const monthAgo = new Date(today.getTime() - 29 * 86_400_000);
  const [draft, setDraft] = useState({ from: dateInputValue(monthAgo), to: dateInputValue(today) });
  const [range, setRange] = useState(draft);
  const [page, setPage] = useState({ page: 1, pageSize: 10 });
  const earnings = useRetailerEarningsQuery({ shopId, ...rangeToApi(range.from, range.to) });
  const settlements = useRetailerSettlementsQuery({ shopId, ...page });
  const loc = i18n.language === 'kn' ? 'kn-IN' : 'en-IN';
  const day = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s).toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  const d = earnings.data;

  const columns: Column<SettlementDTO>[] = [
    { key: 'period', header: t('earnings.period'), render: (s) => `${day(s.periodStart)} – ${day(new Date(new Date(s.periodEnd).getTime() - 1).toISOString())}` },
    { key: 'orders', header: t('earnings.ordersCount'), align: 'right', render: (s) => s.orderCount, hideOnMobile: true },
    { key: 'gross', header: t('earnings.gross'), align: 'right', render: (s) => formatINR(s.grossPaise), hideOnMobile: true },
    { key: 'commission', header: t('earnings.commission'), align: 'right', render: (s) => formatINR(s.commissionPaise), hideOnMobile: true },
    { key: 'adj', header: t('earnings.adjustments'), align: 'right', render: (s) => formatINR(s.adjustmentsPaise), hideOnMobile: true },
    { key: 'net', header: t('earnings.net'), align: 'right', render: (s) => <strong>{formatINR(s.netPaise)}</strong> },
    {
      key: 'status',
      header: t('earnings.status'),
      render: (s) => (
        <Box>
          <StatusChip status={s.status} />
          {s.paidAt && (
            <Typography variant="caption" color="text.secondary" component="div">
              {t('earnings.paidOn', { date: day(s.paidAt) })}
              {s.reference ? ` · ${s.reference}` : ''}
            </Typography>
          )}
        </Box>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader title={t('earnings.title')} subtitle={t('earnings.subtitle')} />
      <Box className="mb-3 flex flex-wrap items-end gap-2">
        <TextField type="date" size="small" label={t('common.from')} value={draft.from} onChange={(e) => setDraft((r) => ({ ...r, from: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
        <TextField type="date" size="small" label={t('common.to')} value={draft.to} onChange={(e) => setDraft((r) => ({ ...r, to: e.target.value }))} slotProps={{ inputLabel: { shrink: true } }} sx={{ width: 170 }} />
        <Button variant="outlined" onClick={() => setRange(draft)} disabled={!draft.from || !draft.to || draft.from > draft.to}>
          {t('common.apply')}
        </Button>
      </Box>
      {earnings.error && <ErrorState error={earnings.error} onRetry={() => void earnings.refetch()} />}
      <Box className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DashboardCard label={t('earnings.gross')} value={d ? formatINR(d.grossPaise) : '—'} hint={d ? t('earnings.ordersN', { count: d.orders }) : undefined} loading={earnings.isLoading} />
        <DashboardCard label={t('earnings.commission')} value={d ? formatINR(d.commissionPaise) : '—'} hint={d?.refundsPaise ? t('earnings.refunds', { amount: formatINR(d.refundsPaise) }) : undefined} loading={earnings.isLoading} />
        <DashboardCard label={t('earnings.net')} value={d ? formatINR(d.netPaise) : '—'} tone="success" loading={earnings.isLoading} />
        <DashboardCard label={t('earnings.unsettled')} value={d ? formatINR(d.unsettledPaise) : '—'} hint={d ? t('earnings.unsettledHint', { count: d.unsettledOrders, paid: formatINR(d.paidOutPaise) }) : undefined} tone="warning" loading={earnings.isLoading} />
      </Box>
      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Typography variant="h4" gutterBottom>
            {t('earnings.chart')}
          </Typography>
          <Box sx={{ height: 240 }} role="img" aria-label={t('earnings.chart')}>
            {d && (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} vertical={false} />
                  <XAxis dataKey="label" tickFormatter={(l: string) => day(l)} tick={{ fontSize: 11, fill: theme.palette.text.secondary }} interval="preserveStartEnd" />
                  <YAxis tickFormatter={(v: number) => formatINR(v)} tick={{ fontSize: 11, fill: theme.palette.text.secondary }} width={72} />
                  <Tooltip formatter={(v) => [formatINR(Number(v)), t('earnings.net')]} labelFormatter={(l) => day(String(l))} />
                  <Bar dataKey="value" fill={theme.palette.primary.main} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </Box>
        </CardContent>
      </Card>
      <Typography variant="h3" sx={{ mt: 4, mb: 1.5 }}>
        {t('earnings.settlements')}
      </Typography>
      <DataTable
        columns={columns}
        rows={settlements.data?.data}
        rowKey={(s) => s.id}
        loading={settlements.isFetching}
        error={settlements.error}
        onRetry={() => void settlements.refetch()}
        meta={settlements.data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        emptyTitle={t('earnings.noSettlements')}
        emptyBody={t('earnings.noSettlementsBody')}
      />
    </Box>
  );
}
