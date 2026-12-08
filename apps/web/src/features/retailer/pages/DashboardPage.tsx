import { useNavigate } from 'react-router-dom';
import { Box, Card, CardContent, Chip, List, ListItem, ListItemText, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import HourglassTopIcon from '@mui/icons-material/HourglassTop';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import PercentIcon from '@mui/icons-material/Percent';
import SavingsOutlinedIcon from '@mui/icons-material/SavingsOutlined';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { EmptyState, ErrorState, PageHeader } from '@/shared/components/Feedback';
import { useRetailerDashboardQuery } from '../api';
import { useCurrentShop } from '../hooks/useCurrentShop';

const shortDate = (label: string, locale: string) =>
  new Date(`${label}T00:00:00`).toLocaleDateString(locale === 'kn' ? 'kn-IN' : 'en-IN', { day: 'numeric', month: 'short' });

export function DashboardPage() {
  const { t, i18n } = useTranslation('retailer');
  const theme = useTheme();
  const navigate = useNavigate();
  const { shopId, shop } = useCurrentShop();
  const { data, isLoading, error, refetch } = useRetailerDashboardQuery(shopId, { pollingInterval: 60_000 });

  return (
    <Box>
      <PageHeader title={t('dashboard.title')} subtitle={shop.name} />
      {error && <ErrorState error={error} onRetry={() => void refetch()} />}
      <Box className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DashboardCard label={t('dashboard.todaySales')} value={data ? formatINR(data.today.salesPaise) : '—'} icon={<TrendingUpIcon />} loading={isLoading} />
        <DashboardCard
          label={t('dashboard.todayOrders')}
          value={data?.today.orders ?? '—'}
          hint={data?.today.cancelled ? t('dashboard.cancelledToday', { count: data.today.cancelled }) : undefined}
          icon={<ShoppingBagOutlinedIcon />}
          loading={isLoading}
        />
        <DashboardCard label={t('dashboard.pending')} value={data?.pendingOrders ?? '—'} tone={data?.pendingOrders ? 'warning' : 'default'} icon={<HourglassTopIcon />} loading={isLoading} onClick={() => navigate('/retailer/orders')} />
        <DashboardCard label={t('dashboard.completed')} value={data?.completedOrders ?? '—'} icon={<TaskAltIcon />} loading={isLoading} />
        <DashboardCard label={t('dashboard.revenue')} value={data ? formatINR(data.totalRevenuePaise) : '—'} icon={<AccountBalanceIcon />} loading={isLoading} />
        <DashboardCard label={t('dashboard.commission')} value={data ? formatINR(data.platformCommissionPaise) : '—'} icon={<PercentIcon />} loading={isLoading} />
        <DashboardCard
          label={t('dashboard.settlement')}
          value={data ? formatINR(data.estimatedSettlementPaise) : '—'}
          hint={data ? t('dashboard.settlementHint', { count: data.unsettledOrders }) : undefined}
          tone="success"
          icon={<SavingsOutlinedIcon />}
          loading={isLoading}
          onClick={() => navigate('/retailer/earnings')}
        />
        <DashboardCard
          label={t('dashboard.lowStock')}
          value={data?.lowStockCount ?? '—'}
          hint={data ? t('dashboard.outOfStockHint', { count: data.outOfStockCount }) : undefined}
          tone={data?.lowStockCount ? 'error' : 'default'}
          icon={<WarningAmberIcon />}
          loading={isLoading}
          onClick={() => navigate('/retailer/inventory?filter=low')}
        />
      </Box>
      {!!data?.awaitingPaymentVerification && (
        <Box sx={{ mt: 2 }}>
          <Chip
            color="warning"
            icon={<QrCodeScannerIcon />}
            label={t('dashboard.awaitingPayment', { count: data.awaitingPaymentVerification })}
            onClick={() => navigate('/retailer/payments')}
            sx={{ maxWidth: '100%' }}
          />
        </Box>
      )}

      <Card sx={{ mt: 3 }}>
        <CardContent>
          <Typography variant="h4" gutterBottom>
            {t('dashboard.salesChart')}
          </Typography>
          <Box sx={{ height: 260 }} role="img" aria-label={t('dashboard.salesChart')}>
            {data && (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data.salesSeries} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="salesFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={theme.palette.primary.main} stopOpacity={0.25} />
                      <stop offset="100%" stopColor={theme.palette.primary.main} stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={theme.palette.divider} vertical={false} />
                  <XAxis dataKey="label" tickFormatter={(l: string) => shortDate(l, i18n.language)} tick={{ fontSize: 11, fill: theme.palette.text.secondary }} interval="preserveStartEnd" />
                  <YAxis tickFormatter={(v: number) => formatINR(v)} tick={{ fontSize: 11, fill: theme.palette.text.secondary }} width={72} />
                  <Tooltip formatter={(v) => [formatINR(Number(v)), t('dashboard.sales')]} labelFormatter={(l) => shortDate(String(l), i18n.language)} />
                  <Area type="monotone" dataKey="value" stroke={theme.palette.primary.main} strokeWidth={2} fill="url(#salesFill)" />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </Box>
        </CardContent>
      </Card>

      <Box className="mt-3 grid gap-3 md:grid-cols-2">
        <Card>
          <CardContent>
            <Typography variant="h4">{t('dashboard.bestSellers')}</Typography>
            <Typography variant="caption" color="text.secondary">
              {t('dashboard.bestSellersHint')}
            </Typography>
            {data && data.bestSellers.length === 0 && <EmptyState title={t('dashboard.noBestSellers')} />}
            <List dense>
              {data?.bestSellers.map((b, i) => (
                <ListItem key={b.variantId} disableGutters secondaryAction={<Typography fontWeight={600}>{formatINR(b.revenuePaise)}</Typography>}>
                  <ListItemText primary={`${i + 1}. ${b.productName}`} secondary={`${b.variantLabel} · ${t('dashboard.sold', { count: b.quantity })}`} sx={{ pr: 10 }} />
                </ListItem>
              ))}
            </List>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Typography variant="h4">{t('dashboard.lowStockList')}</Typography>
            {data && data.lowStock.length === 0 && <EmptyState title={t('dashboard.noLowStock')} />}
            <List dense>
              {data?.lowStock.map((l) => (
                <ListItem
                  key={l.variantId}
                  disableGutters
                  secondaryAction={<Chip size="small" color={l.availableQty === 0 ? 'error' : 'warning'} variant="outlined" label={t('dashboard.left', { count: l.availableQty })} />}
                >
                  <ListItemText primary={l.productName} secondary={`${l.variantLabel} · ${l.sku}`} sx={{ pr: 10 }} />
                </ListItem>
              ))}
            </List>
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
}
