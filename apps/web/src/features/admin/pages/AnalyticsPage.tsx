import type { ReactNode } from 'react';
import { Box, Card, CardContent, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { ErrorState, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCoreAnalyticsQuery } from '../api/coreApi';
import { DateRangeBar, useDateRange } from '../components/core/DateRangeBar';
import { BarsChart, ChartCard, SimpleTable, TrendLineChart, seriesSummary } from '../components/core/Charts';
import { fmtINRCompact, fmtRatio, formatINR } from '../utils/format';
import { shortLabel } from '../utils/chartTheme';

const minutes = (v: number | null) => (v == null ? '–' : `${v} min`);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box component="section" aria-label={title} className="flex flex-col gap-3">
      <Typography variant="h4" component="h2">
        {title}
      </Typography>
      {children}
    </Box>
  );
}

export default function AnalyticsPage() {
  const { t } = useTranslation('admin');
  const { from, to } = useDateRange(30);
  const { data, isLoading, isFetching, error, refetch } = useCoreAnalyticsQuery({ from, to });
  const rupees = (v: number) => formatINR(v);
  const n = (v: number) => v.toLocaleString('en-IN');

  if (error) {
    return (
      <Box>
        <PageHeader title={t('nav.analytics')} actions={<DateRangeBar />} />
        <ErrorState error={error} onRetry={() => void refetch()} />
      </Box>
    );
  }

  const ret = data?.retention;
  const rec = data?.reconciliation;

  return (
    <Box>
      <PageHeader title={t('nav.analytics')} subtitle={t('analytics.subtitle')} actions={<DateRangeBar />} />
      <Box className="flex flex-col gap-6" sx={{ opacity: isFetching && !isLoading ? 0.7 : 1 }}>
        <Section title={t('analytics.demand')}>
          <Box className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              title={t('analytics.byLocation')}
              loading={isLoading}
              empty={!data?.demandByLocation.length}
              summary={seriesSummary(t('analytics.byLocation'), (data?.demandByLocation ?? []).map((l) => ({ label: l.name, value: l.orders })), (v) => String(v))}
              chart={<BarsChart horizontal data={data?.demandByLocation ?? []} xKey="name" series={[{ key: 'orders', name: t('analytics.orders') }]} format={n} />}
              table={
                <SimpleTable
                  head={[t('analytics.town'), t('analytics.orders'), t('charts.delivered'), t('analytics.gmv')]}
                  rows={(data?.demandByLocation ?? []).map((l) => [l.name, n(l.orders), n(l.delivered), rupees(l.gmvPaise)])}
                />
              }
            />
            <ChartCard
              title={t('analytics.byZone')}
              loading={isLoading}
              empty={!data?.demandByZone.length}
              summary={seriesSummary(t('analytics.byZone'), (data?.demandByZone ?? []).map((z) => ({ label: z.zoneName, value: z.orders })), (v) => String(v))}
              chart={<BarsChart horizontal data={data?.demandByZone ?? []} xKey="zoneName" series={[{ key: 'orders', name: t('analytics.orders') }]} format={n} />}
              table={
                <SimpleTable
                  head={[t('analytics.zone'), t('analytics.town'), t('analytics.orders'), t('analytics.customers'), t('analytics.gmv')]}
                  rows={(data?.demandByZone ?? []).map((z) => [z.zoneName, z.locationName, n(z.orders), n(z.customers), rupees(z.gmvPaise)])}
                />
              }
            />
          </Box>
        </Section>

        <Section title={t('analytics.gmvVsNet')}>
          <ChartCard
            title={t('analytics.gmvVsNet')}
            subtitle={t('analytics.gmvVsNetHint')}
            loading={isLoading}
            empty={!data?.gmvVsNet.some((p) => p.gmvPaise > 0)}
            summary={seriesSummary(t('analytics.gmv'), (data?.gmvVsNet ?? []).map((p) => ({ label: p.label, value: p.gmvPaise })), rupees)}
            chart={
              <TrendLineChart
                data={data?.gmvVsNet ?? []}
                xKey="label"
                series={[
                  { key: 'gmvPaise', name: t('analytics.gmv') },
                  { key: 'netRevenuePaise', name: t('analytics.netRevenue') },
                ]}
                format={rupees}
                axisFormat={fmtINRCompact}
              />
            }
            table={
              <SimpleTable
                head={[t('charts.day'), t('analytics.gmv'), t('analytics.netRevenue')]}
                rows={(data?.gmvVsNet ?? []).map((p) => [shortLabel(p.label), rupees(p.gmvPaise), rupees(p.netRevenuePaise)])}
              />
            }
          />
        </Section>

        <Section title={t('analytics.retention')}>
          <Box className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
            <DashboardCard label={t('analytics.customersServed')} value={ret ? n(ret.customers) : '–'} loading={isLoading} />
            <DashboardCard label={t('analytics.repeatCustomers')} value={ret ? n(ret.repeatCustomers) : '–'} loading={isLoading} />
            <DashboardCard label={t('analytics.repeatRate')} value={ret ? fmtRatio(ret.repeatOrderRate) : '–'} hint={t('analytics.repeatRateHint')} loading={isLoading} tone="success" />
            <DashboardCard label={t('analytics.returning')} value={ret ? n(ret.returningCustomers) : '–'} loading={isLoading} />
            <DashboardCard label={t('analytics.newCustomers')} value={ret ? n(ret.newCustomers) : '–'} loading={isLoading} />
            <DashboardCard label={t('analytics.ordersPerCustomer')} value={ret ? ret.ordersPerCustomer.toFixed(2) : '–'} loading={isLoading} />
          </Box>
        </Section>

        <Section title={t('analytics.retailerComparison')}>
          <ChartCard
            title={t('analytics.retailerComparison')}
            loading={isLoading}
            empty={!data?.retailers.length}
            height={Math.max(220, Math.min(20, data?.retailers.length ?? 0) * 34)}
            summary={seriesSummary(t('analytics.retailerComparison'), (data?.retailers ?? []).map((r) => ({ label: r.name, value: r.gmvPaise })), rupees)}
            chart={
              <BarsChart
                horizontal
                data={(data?.retailers ?? []).slice(0, 20).map((r) => ({ name: r.name, gmv: r.gmvPaise, commission: r.commissionPaise }))}
                xKey="name"
                series={[
                  { key: 'gmv', name: t('analytics.gmv') },
                  { key: 'commission', name: t('analytics.commission') },
                ]}
                format={rupees}
                axisFormat={fmtINRCompact}
              />
            }
            table={
              <SimpleTable
                head={[t('charts.shop'), t('analytics.orders'), t('charts.delivered'), t('charts.cancelled'), t('analytics.cancelRate'), t('analytics.gmv'), t('analytics.commission'), t('charts.avgPrep'), t('charts.rating')]}
                rows={(data?.retailers ?? []).map((r) => [
                  r.name,
                  n(r.orders),
                  n(r.delivered),
                  n(r.cancelled),
                  r.orders ? fmtRatio(r.cancelled / r.orders) : '–',
                  rupees(r.gmvPaise),
                  rupees(r.commissionPaise),
                  minutes(r.avgPrepMinutes),
                  r.rating.toFixed(1),
                ])}
              />
            }
          />
        </Section>

        <Section title={t('analytics.warehouseComparison')}>
          <Card>
            <CardContent>
              <SimpleTable
                head={[t('charts.warehouse'), t('analytics.orders'), t('charts.delivered'), t('charts.cancelled'), t('analytics.gmv'), t('charts.avgPick'), t('charts.avgDelivery')]}
                rows={(data?.warehouses ?? []).map((w) => [`${w.code} · ${w.name}`, n(w.orders), n(w.delivered), n(w.cancelled), rupees(w.gmvPaise), minutes(w.avgPickMinutes), minutes(w.avgDeliveryMinutes)])}
              />
              {!isLoading && !data?.warehouses.length && <Typography color="text.secondary">{t('charts.noData')}</Typography>}
            </CardContent>
          </Card>
        </Section>

        <Section title={t('analytics.riderPerformance')}>
          <Card>
            <CardContent>
              <SimpleTable
                head={[t('charts.rider'), t('charts.deliveries'), t('charts.avgDelivery'), t('charts.rejectedOffers'), t('charts.earnings'), t('charts.rating')]}
                rows={(data?.riders ?? []).map((r) => [r.name, n(r.deliveries), minutes(r.avgDeliveryMinutes), n(r.rejectedOffers), rupees(r.earningsPaise), r.rating.toFixed(1)])}
              />
              {!isLoading && !data?.riders.length && <Typography color="text.secondary">{t('charts.noData')}</Typography>}
            </CardContent>
          </Card>
        </Section>

        <Section title={t('analytics.topProducts')}>
          <ChartCard
            title={t('analytics.topProducts')}
            subtitle={t('analytics.topProductsHint')}
            loading={isLoading}
            empty={!data?.topProducts.length}
            height={Math.max(220, (data?.topProducts.length ?? 0) * 30)}
            summary={seriesSummary(t('analytics.topProducts'), (data?.topProducts ?? []).map((p) => ({ label: p.productName, value: p.quantity })), (v) => String(v))}
            chart={
              <BarsChart
                horizontal
                data={(data?.topProducts ?? []).map((p) => ({ name: `${p.productName} ${p.variantLabel}`, quantity: p.quantity }))}
                xKey="name"
                series={[{ key: 'quantity', name: t('analytics.unitsSold') }]}
                format={n}
              />
            }
            table={
              <SimpleTable
                head={[t('analytics.product'), t('analytics.unitsSold'), t('analytics.orders'), t('analytics.revenue')]}
                rows={(data?.topProducts ?? []).map((p) => [`${p.productName} · ${p.variantLabel}`, n(p.quantity), n(p.orders), rupees(p.revenuePaise)])}
              />
            }
          />
        </Section>

        <Section title={t('analytics.reconciliation')}>
          <Box className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <DashboardCard label={t('analytics.codInHand')} value={rec ? rupees(rec.codCashInHandPaise) : '–'} loading={isLoading} tone={rec && rec.codCashInHandPaise > 0 ? 'warning' : 'default'} />
            <DashboardCard
              label={t('analytics.deliveredNotVerified')}
              value={rec ? n(rec.deliveredNotVerified) : '–'}
              hint={t('analytics.deliveredNotVerifiedHint')}
              loading={isLoading}
              tone={rec && rec.deliveredNotVerified > 0 ? 'error' : 'default'}
            />
          </Box>
          <Box className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardContent>
                <Typography variant="h5" component="h3" sx={{ mb: 1 }}>
                  {t('analytics.byPaymentStatus')}
                </Typography>
                <SimpleTable
                  head={[t('core.status'), t('analytics.count'), t('analytics.expected'), t('analytics.received')]}
                  rows={(rec?.byStatus ?? []).map((s) => [<StatusChip key={s.status} status={s.status} />, n(s.count), rupees(s.amountPaise), rupees(s.receivedPaise)])}
                />
              </CardContent>
            </Card>
            <Card>
              <CardContent>
                <Typography variant="h5" component="h3" sx={{ mb: 1 }}>
                  {t('analytics.byPaymentType')}
                </Typography>
                <SimpleTable
                  head={[t('core.type'), t('analytics.count'), t('analytics.expected'), t('analytics.received')]}
                  rows={(rec?.byType ?? []).map((s) => [t(`core.paymentType.${s.type}`), n(s.count), rupees(s.amountPaise), rupees(s.receivedPaise)])}
                />
              </CardContent>
            </Card>
          </Box>
        </Section>
      </Box>
    </Box>
  );
}
