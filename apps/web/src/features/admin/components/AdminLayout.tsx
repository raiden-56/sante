import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { Chip } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS } from '@santhe/shared';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import CurrencyExchangeOutlinedIcon from '@mui/icons-material/CurrencyExchangeOutlined';
import RequestQuoteOutlinedIcon from '@mui/icons-material/RequestQuoteOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutline';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import MapOutlinedIcon from '@mui/icons-material/MapOutlined';
import CampaignOutlinedIcon from '@mui/icons-material/CampaignOutlined';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import TuneOutlinedIcon from '@mui/icons-material/TuneOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import { OpsLayout, type NavItem } from '@/shared/components/OpsLayout';
import { useAppSelector } from '@/app/store';
import { useApprovalCountsQuery } from '../api/shellApi';

const P = PERMISSIONS;

/** Every admin page with the permission that unlocks it. Support agents (ticket + order access) see Orders and Support only. */
export const ADMIN_PAGES: Array<{ key: string; to: string; perms: string[]; icon: ReactNode; end?: boolean }> = [
  { key: 'dashboard', to: '/admin', perms: [P.ADMIN_DASHBOARD], icon: <DashboardOutlinedIcon fontSize="small" />, end: true },
  { key: 'analytics', to: '/admin/analytics', perms: [P.ADMIN_DASHBOARD], icon: <InsightsOutlinedIcon fontSize="small" /> },
  { key: 'orders', to: '/admin/orders', perms: [P.ORDER_MANAGE_ALL], icon: <ReceiptLongOutlinedIcon fontSize="small" /> },
  { key: 'payments', to: '/admin/payments', perms: [P.PAYMENT_RECONCILE], icon: <AccountBalanceWalletOutlinedIcon fontSize="small" /> },
  { key: 'refunds', to: '/admin/refunds', perms: [P.REFUND_MANAGE], icon: <CurrencyExchangeOutlinedIcon fontSize="small" /> },
  { key: 'settlements', to: '/admin/settlements', perms: [P.SETTLEMENT_MANAGE], icon: <RequestQuoteOutlinedIcon fontSize="small" /> },
  { key: 'approvals', to: '/admin/approvals', perms: [P.SHOP_APPROVE, P.RIDER_MANAGE], icon: <FactCheckOutlinedIcon fontSize="small" /> },
  { key: 'users', to: '/admin/users', perms: [P.USER_MANAGE], icon: <PeopleOutlineIcon fontSize="small" /> },
  { key: 'shops', to: '/admin/shops', perms: [P.SHOP_APPROVE], icon: <StorefrontOutlinedIcon fontSize="small" /> },
  { key: 'warehouses', to: '/admin/warehouses', perms: [P.WAREHOUSE_MANAGE], icon: <WarehouseOutlinedIcon fontSize="small" /> },
  { key: 'riders', to: '/admin/riders', perms: [P.RIDER_MANAGE], icon: <TwoWheelerOutlinedIcon fontSize="small" /> },
  { key: 'catalogue', to: '/admin/catalogue', perms: [P.CATALOG_MANAGE], icon: <Inventory2OutlinedIcon fontSize="small" /> },
  { key: 'marketing', to: '/admin/marketing', perms: [P.COUPON_MANAGE], icon: <LocalOfferOutlinedIcon fontSize="small" /> },
  { key: 'zones', to: '/admin/zones', perms: [P.ZONE_MANAGE], icon: <MapOutlinedIcon fontSize="small" /> },
  { key: 'notifications', to: '/admin/notifications', perms: [P.NOTIFICATION_BROADCAST], icon: <CampaignOutlinedIcon fontSize="small" /> },
  { key: 'support', to: '/admin/support', perms: [P.TICKET_MANAGE], icon: <SupportAgentOutlinedIcon fontSize="small" /> },
  { key: 'roles', to: '/admin/roles', perms: [P.ROLE_MANAGE], icon: <AdminPanelSettingsOutlinedIcon fontSize="small" /> },
  { key: 'settings', to: '/admin/settings', perms: [P.SETTINGS_MANAGE], icon: <TuneOutlinedIcon fontSize="small" /> },
  { key: 'audit', to: '/admin/audit', perms: [P.AUDIT_READ], icon: <HistoryEduOutlinedIcon fontSize="small" /> },
];

export function usePermissions(): Set<string> {
  const perms = useAppSelector((s) => s.auth.user?.permissions);
  return new Set(perms ?? []);
}

/** First page this user may open (support agents land on the support desk). */
export function useAdminHome(): string {
  const perms = usePermissions();
  return ADMIN_PAGES.find((p) => p.perms.some((x) => perms.has(x)))?.to ?? '/';
}

/** Route-level permission gate inside /admin. The API enforces the same rule. */
export function RequirePermission({ perms, children }: { perms: string[]; children: ReactNode }) {
  const have = usePermissions();
  const home = useAdminHome();
  if (perms.some((p) => have.has(p))) return <>{children}</>;
  return <Navigate to={home === '/admin' ? '/' : home} replace />;
}

const badge = (n: number | undefined) =>
  n ? <Chip size="small" color="secondary" label={n > 99 ? '99+' : n} sx={{ height: 20, fontSize: 11, ml: 1 }} /> : undefined;

export function AdminLayout() {
  const { t } = useTranslation('admin');
  const perms = usePermissions();
  const canSeeCounts = [P.SHOP_APPROVE, P.RIDER_MANAGE, P.ADMIN_DASHBOARD].some((p) => perms.has(p));
  const { data: counts } = useApprovalCountsQuery(undefined, { skip: !canSeeCounts, pollingInterval: 60_000 });

  const nav: NavItem[] = ADMIN_PAGES.filter((p) => p.perms.some((x) => perms.has(x))).map((p) => ({
    to: p.to,
    end: p.end,
    icon: p.icon,
    label: t(`nav.${p.key}`),
    badge: p.key === 'approvals' ? badge(counts?.total) : p.key === 'refunds' ? badge(counts?.openRefunds) : p.key === 'support' ? badge(counts?.openTickets) : undefined,
  }));

  return <OpsLayout title={t('title')} nav={nav} />;
}
