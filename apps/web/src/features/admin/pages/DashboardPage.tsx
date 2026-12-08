import { Box } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { ErrorState, PageHeader } from '@/shared/components/Feedback';
import { useCoreDashboardQuery } from '../api/coreApi';
import { DateRangeBar, useDateRange } from '../components/core/DateRangeBar';
import { KpiGrid } from '../components/core/KpiGrid';
import { BarsChart, ChartCard, SimpleTable, TrendLineChart, seriesSummary } from '../components/core/Charts';
import { fmtINRCompact, formatINR } from '../utils/format';
import { shortLabel } from '../utils/chartTheme';

const minutes = (v: number | null) => (v == null ? '–' : `${v} min`);

export default function DashboardPage() {
  const { t } = useTranslation('admin');
  const { from, to } = useDateRange(30);
  const { data, isLoading, isFetching, error, refetch } = useCoreDashboardQuery({ from, to });
  const c = data?.charts;
  const rupees = (v: number) => formatINR(v);

  return (
    <Box>
      <PageHeader title={t('nav.dashboard')} subtitle={t('dashboard.subtitle')} actions={<DateRangeBar />} />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : (
        <Box className="flex flex-col gap-4" sx={{ opacity: isFetching && !isLoading ? 0.7 : 1, transition: 'opacity .2s' }}>
          <KpiGrid kpis={data?.kpis} loading={isLoading} />

          <Box className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              title={t('dashboard.dailyRevenue')}
              subtitle={t('dashboard.dailyRevenueHint')}
              loading={isLoading}
              empty={!c?.dailyRevenue.some((p) => p.value > 0)}
              summary={seriesSummary(t('dashboard.dailyRevenue'), c?.dailyRevenue ?? [], rupees)}
              chart={<TrendLineChart data={c?.dailyRevenue ?? []} xKey="label" series={[{ key: 'value', name: t('dashboard.revenue') }]} format={rupees} axisFormat={fmtINRCompact} />}
              table={<SimpleTable head={[t('charts.day'), t('dashboard.revenue')]} rows={(c?.dailyRevenue ?? []).map((p) => [shortLabel(p.label), rupees(p.value)])} />}
            />
            <ChartCard
              title={t('dashboard.weeklyOrders')}
              subtitle={t('dashboard.weeklyOrdersHint')}
              loading={isLoading}
              empty={!c?.weeklyOrders.length}
              summary={seriesSummary(t('dashboard.weeklyOrders'), c?.weeklyOrders ?? [], (v) => String(v))}
              chart={<BarsChart data={c?.weeklyOrders ?? []} xKey="label" series={[{ key: 'value', name: t('dashboard.orders') }]} format={(v) => v.toLocaleString('en-IN')} />}
              table={<SimpleTable head={[t('charts.weekOf'), t('dashboard.orders')]} rows={(c?.weeklyOrders ?? []).map((p) => [shortLabel(p.label), p.value])} />}
            />
            <ChartCard
              title={t('dashboard.monthlyRevenue')}
              subtitle={t('dashboard.monthlyRevenueHint')}
              loading={isLoading}
              empty={!c?.monthlyRevenue.some((p) => p.value > 0)}
              summary={seriesSummary(t('dashboard.monthlyRevenue'), c?.monthlyRevenue ?? [], rupees)}
              chart={<BarsChart data={c?.monthlyRevenue ?? []} xKey="label" series={[{ key: 'value', name: t('dashboard.revenue') }]} format={rupees} axisFormat={fmtINRCompact} />}
              table={<SimpleTable head={[t('charts.month'), t('dashboard.revenue')]} rows={(c?.monthlyRevenue ?? []).map((p) => [shortLabel(p.label), rupees(p.value)])} />}
            />
            <ChartCard
              title={t('dashboard.categorySales')}
              subtitle={t('dashboard.categorySalesHint')}
              loading={isLoading}
              empty={!c?.categorySales.length}
              summary={seriesSummary(t('dashboard.categorySales'), c?.categorySales ?? [], rupees)}
              chart={<BarsChart horizontal data={c?.categorySales ?? []} xKey="label" series={[{ key: 'value', name: t('dashboard.sales') }]} format={rupees} axisFormat={fmtINRCompact} />}
              table={<SimpleTable head={[t('charts.category'), t('dashboard.sales')]} rows={(c?.categorySales ?? []).map((p) => [p.label, rupees(p.value)])} />}
            />
          </Box>

          <ChartCard
            title={t('dashboard.retailerPerformance')}
            subtitle={t('dashboard.retailerPerformanceHint')}
            loading={isLoading}
            empty={!c?.retailerPerformance.length}
            height={Math.max(200, (c?.retailerPerformance.length ?? 0) * 36)}
            summary={seriesSummary(
              t('dashboard.retailerPerformance'),
              (c?.retailerPerformance ?? []).map((r) => ({ label: r.name, value: r.gmvPaise })),
              rupees,
            )}
            chart={
              <BarsChart
                horizontal
                data={(c?.retailerPerformance ?? []).map((r) => ({ name: r.name, gmv: r.gmvPaise }))}
                xKey="name"
                series={[{ key: 'gmv', name: t('dashboard.gmv') }]}
                format={rupees}
                axisFormat={fmtINRCompact}
              />
            }
            table={
              <SimpleTable
                head={[t('charts.shop'), t('dashboard.orders'), t('charts.delivered'), t('charts.cancelled'), t('dashboard.gmv'), t('dashboard.kpi.commission'), t('charts.avgPrep'), t('charts.rating')]}
                rows={(c?.retailerPerformance ?? []).map((r) => [r.name, r.orders, r.delivered, r.cancelled, rupees(r.gmvPaise), rupees(r.commissionPaise), minutes(r.avgPrepMinutes), r.rating.toFixed(1)])}
              />
            }
          />

          <Box className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ChartCard
              title={t('dashboard.warehousePerformance')}
              loading={isLoading}
              empty={!c?.warehousePerformance.length}
              summary={seriesSummary(
                t('dashboard.warehousePerformance'),
                (c?.warehousePerformance ?? []).map((w) => ({ label: w.name, value: w.delivered })),
                (v) => String(v),
              )}
              chart={
                <BarsChart
                  data={(c?.warehousePerformance ?? []).map((w) => ({ code: w.code, delivered: w.delivered, cancelled: w.cancelled }))}
                  xKey="code"
                  series={[
                    { key: 'delivered', name: t('charts.delivered') },
                    { key: 'cancelled', name: t('charts.cancelled') },
                  ]}
                  format={(v) => v.toLocaleString('en-IN')}
                />
              }
              table={
                <SimpleTable
                  head={[t('charts.warehouse'), t('dashboard.orders'), t('charts.delivered'), t('charts.cancelled'), t('dashboard.gmv'), t('charts.avgPick'), t('charts.avgDelivery')]}
                  rows={(c?.warehousePerformance ?? []).map((w) => [`${w.code} · ${w.name}`, w.orders, w.delivered, w.cancelled, rupees(w.gmvPaise), minutes(w.avgPickMinutes), minutes(w.avgDeliveryMinutes)])}
                />
              }
            />
            <ChartCard
              title={t('dashboard.deliveryPerformance')}
              subtitle={t('dashboard.deliveryPerformanceHint')}
              loading={isLoading}
              empty={!c?.deliveryPerformance.length}
              summary={seriesSummary(
                t('dashboard.deliveryPerformance'),
                (c?.deliveryPerformance ?? []).map((r) => ({ label: r.name, value: r.deliveries })),
                (v) => String(v),
              )}
              chart={
                <BarsChart
                  horizontal
                  data={(c?.deliveryPerformance ?? []).map((r) => ({ name: r.name, deliveries: r.deliveries }))}
                  xKey="name"
                  series={[{ key: 'deliveries', name: t('charts.deliveries') }]}
                  format={(v) => v.toLocaleString('en-IN')}
                />
              }
              table={
                <SimpleTable
                  head={[t('charts.rider'), t('charts.deliveries'), t('charts.avgDelivery'), t('charts.rejectedOffers'), t('charts.earnings'), t('charts.rating')]}
                  rows={(c?.deliveryPerformance ?? []).map((r) => [r.name, r.deliveries, minutes(r.avgDeliveryMinutes), r.rejectedOffers, rupees(r.earningsPaise), r.rating.toFixed(1)])}
                />
              }
            />
          </Box>
        </Box>
      )}
    </Box>
  );
}
