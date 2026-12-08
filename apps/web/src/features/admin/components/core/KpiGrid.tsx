import { Box } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { KpiDTO } from '@santhe/shared';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import PercentIcon from '@mui/icons-material/Percent';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutline';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import CurrencyExchangeOutlinedIcon from '@mui/icons-material/CurrencyExchangeOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { fmtRatio, formatINR } from '../../utils/format';

/** One DashboardCard per KpiDTO field. Cards that lead somewhere actionable are clickable. */
export function KpiGrid({ kpis, loading }: { kpis: KpiDTO | undefined; loading?: boolean }) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const k = kpis;
  const num = (v: number | undefined) => (v == null ? '–' : v.toLocaleString('en-IN'));
  const money = (v: number | undefined) => (v == null ? '–' : formatINR(v));
  const cards = [
    { key: 'gmv', value: money(k?.gmvPaise), icon: <PaymentsOutlinedIcon />, hint: t('dashboard.kpiHint.gmv') },
    { key: 'revenue', value: money(k?.revenuePaise), icon: <TrendingUpIcon />, hint: t('dashboard.kpiHint.revenue'), tone: 'success' as const },
    { key: 'commission', value: money(k?.commissionPaise), icon: <PercentIcon />, hint: t('dashboard.kpiHint.commission') },
    { key: 'orders', value: num(k?.orders), icon: <ReceiptLongOutlinedIcon />, to: '/admin/orders' },
    { key: 'activeCustomers', value: num(k?.activeCustomers), icon: <PeopleOutlineIcon /> },
    { key: 'deliverySuccessRate', value: k ? fmtRatio(k.deliverySuccessRate) : '–', icon: <TaskAltIcon />, hint: t('dashboard.kpiHint.successRate') },
    { key: 'retailers', value: num(k?.retailers), icon: <StorefrontOutlinedIcon />, to: '/admin/shops' },
    { key: 'warehouses', value: num(k?.warehouses), icon: <WarehouseOutlinedIcon />, to: '/admin/warehouses' },
    { key: 'deliveryPartners', value: num(k?.deliveryPartners), icon: <TwoWheelerOutlinedIcon />, to: '/admin/riders' },
    { key: 'pendingApprovals', value: num(k?.pendingApprovals), icon: <FactCheckOutlinedIcon />, to: '/admin/approvals', tone: k && k.pendingApprovals > 0 ? ('warning' as const) : undefined },
    { key: 'pendingPayments', value: num(k?.pendingPayments), icon: <HourglassEmptyIcon />, to: '/admin/payments', tone: k && k.pendingPayments > 0 ? ('warning' as const) : undefined },
    { key: 'cancelledOrders', value: num(k?.cancelledOrders), icon: <CancelOutlinedIcon />, to: '/admin/orders?status=CANCELLED,REJECTED', tone: k && k.cancelledOrders > 0 ? ('error' as const) : undefined },
    { key: 'refunds', value: money(k?.refundsPaise), icon: <CurrencyExchangeOutlinedIcon />, to: '/admin/refunds' },
  ];
  return (
    <Box className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {cards.map((c) => (
        <DashboardCard
          key={c.key}
          label={t(`dashboard.kpi.${c.key}`)}
          value={c.value}
          hint={c.hint}
          icon={c.icon}
          tone={c.tone}
          loading={loading}
          onClick={c.to ? () => navigate(c.to) : undefined}
        />
      ))}
    </Box>
  );
}
