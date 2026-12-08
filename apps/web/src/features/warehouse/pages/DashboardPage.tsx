import { Box, Card, CardContent, Typography, useTheme } from '@mui/material';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import SpeedOutlinedIcon from '@mui/icons-material/SpeedOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import BrokenImageOutlinedIcon from '@mui/icons-material/BrokenImageOutlined';
import ShoppingCartCheckoutOutlinedIcon from '@mui/icons-material/ShoppingCartCheckoutOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { OrderStatus } from '@santhe/shared';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useWhDashboardQuery } from '../api';
import { useWarehouse } from '../WarehouseLayout';

const STATUS_ORDER: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'PACKED', 'RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REJECTED'];

export function DashboardPage() {
  const { t } = useTranslation('warehouse');
  const theme = useTheme();
  const navigate = useNavigate();
  const { warehouseId, warehouse } = useWarehouse();
  const { data, isLoading, error, refetch } = useWhDashboardQuery({ warehouseId }, { pollingInterval: 60_000 });

  if (isLoading) return <LoadingSkeleton variant="cards" count={8} />;
  if (error || !data) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const series = data.ordersSeries.map((p, i) => ({ label: p.label.slice(5), orders: p.value, delivered: data.deliveredSeries[i]?.value ?? 0 }));
  const statuses = STATUS_ORDER.filter((s) => (data.ordersByStatusToday[s] ?? 0) > 0);
  const capTone = data.capacityUsedPct >= 90 ? 'error' : data.capacityUsedPct >= 70 ? 'warning' : 'default';

  return (
    <Box>
      <PageHeader title={t('dashboard.title')} subtitle={t('dashboard.subtitle', { name: warehouse.name })} />
      <Box className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <DashboardCard label={t('dashboard.ordersToday')} value={data.ordersToday} icon={<ReceiptLongOutlinedIcon />} onClick={() => navigate('/warehouse/orders')} />
        <DashboardCard
          label={t('dashboard.lastHour')}
          value={data.ordersLastHour}
          hint={t('dashboard.lastHourHint', { pct: data.capacityUsedPct, cap: data.capacityPerHour })}
          icon={<SpeedOutlinedIcon />}
          tone={capTone}
        />
        <DashboardCard
          label={t('dashboard.lowStock')}
          value={data.lowStockCount}
          hint={t('dashboard.outOfStock', { count: data.outOfStockCount })}
          icon={<WarningAmberOutlinedIcon />}
          tone={data.lowStockCount > 0 ? 'warning' : 'default'}
          onClick={() => navigate('/warehouse/inventory?filter=low')}
        />
        <DashboardCard
          label={t('dashboard.expiring')}
          value={data.expiringIn7Days.batches}
          hint={t('dashboard.expiringHint', { units: data.expiringIn7Days.units, batches: data.expiringIn7Days.batches })}
          icon={<EventBusyOutlinedIcon />}
          tone={data.expiringIn7Days.batches > 0 ? 'warning' : 'default'}
          onClick={() => navigate('/warehouse/batches')}
        />
        <DashboardCard
          label={t('dashboard.expired')}
          value={data.expiredNotWrittenOff}
          icon={<EventBusyOutlinedIcon />}
          tone={data.expiredNotWrittenOff > 0 ? 'error' : 'default'}
          onClick={() => navigate('/warehouse/batches?tab=expired')}
        />
        <DashboardCard label={t('dashboard.damaged')} value={data.damagedQty} icon={<BrokenImageOutlinedIcon />} onClick={() => navigate('/warehouse/damaged')} />
        <DashboardCard
          label={t('dashboard.pendingPos')}
          value={data.pendingPurchaseOrders}
          hint={t('dashboard.draftPos', { count: data.draftPurchaseOrders })}
          icon={<ShoppingCartCheckoutOutlinedIcon />}
          onClick={() => navigate('/warehouse/purchase-orders')}
        />
        <DashboardCard label={t('dashboard.incoming')} value={data.incomingTransfers} icon={<SwapHorizOutlinedIcon />} onClick={() => navigate('/warehouse/transfers')} />
      </Box>

      <Box className="mt-4 grid gap-3 lg:grid-cols-3">
        <Card>
          <CardContent>
            <Typography variant="h4" sx={{ mb: 1.5 }}>
              {t('dashboard.byStatus')}
            </Typography>
            {statuses.length === 0 ? (
              <Typography color="text.secondary">{t('dashboard.noOrdersToday')}</Typography>
            ) : (
              <Box className="flex flex-col gap-2">
                {statuses.map((s) => (
                  <Box key={s} className="flex items-center justify-between">
                    <StatusChip status={s} />
                    <Typography fontWeight={700}>{data.ordersByStatusToday[s]}</Typography>
                  </Box>
                ))}
              </Box>
            )}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardContent>
            <Typography variant="h4" sx={{ mb: 1.5 }}>
              {t('dashboard.series')}
            </Typography>
            <Box sx={{ height: 260 }} role="img" aria-label={t('dashboard.series')}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: theme.palette.text.secondary }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: theme.palette.text.secondary }} />
                  <Tooltip contentStyle={{ borderRadius: 4, borderColor: theme.palette.divider, background: theme.palette.background.paper }} />
                  <Bar dataKey="orders" name={t('dashboard.orders')} fill={theme.palette.primary.main} radius={[4, 4, 0, 0]} />
                  <Bar dataKey="delivered" name={t('dashboard.delivered')} fill={theme.palette.secondary.main} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Box>
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
}
