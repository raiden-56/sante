import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { PERMISSIONS } from '@santhe/shared';
import { RequireRole } from '@/shared/components/Guards';
import { LoadingSkeleton } from '@/shared/components/Feedback';
import { AdminLayout, RequirePermission } from './components/AdminLayout';

const P = PERMISSIONS;
const load = (factory: () => Promise<{ default: ComponentType }>) => lazy(factory);

const DashboardPage = load(() => import('./pages/DashboardPage'));
const AnalyticsPage = load(() => import('./pages/AnalyticsPage'));
const OrdersPage = load(() => import('./pages/OrdersPage'));
const PaymentsPage = load(() => import('./pages/PaymentsPage'));
const RefundsPage = load(() => import('./pages/RefundsPage'));
const SettlementsPage = load(() => import('./pages/SettlementsPage'));
const ApprovalsPage = load(() => import('./pages/ApprovalsPage'));
const UsersPage = load(() => import('./pages/UsersPage'));
const UserDetailPage = load(() => import('./pages/UserDetailPage'));
const ShopsPage = load(() => import('./pages/ShopsPage'));
const ShopDetailPage = load(() => import('./pages/ShopDetailPage'));
const WarehousesPage = load(() => import('./pages/WarehousesPage'));
const WarehouseDetailPage = load(() => import('./pages/WarehouseDetailPage'));
const RidersPage = load(() => import('./pages/RidersPage'));
const RiderDetailPage = load(() => import('./pages/RiderDetailPage'));
const CataloguePage = load(() => import('./pages/CataloguePage'));
const ProductEditPage = load(() => import('./pages/ProductEditPage'));
const MarketingPage = load(() => import('./pages/MarketingPage'));
const ZonesPage = load(() => import('./pages/ZonesPage'));
const NotificationsPage = load(() => import('./pages/NotificationsPage'));
const SupportDeskPage = load(() => import('./pages/SupportDeskPage'));
const SupportTicketPage = load(() => import('./pages/SupportTicketPage'));
const RolesPage = load(() => import('./pages/RolesPage'));
const SettingsPage = load(() => import('./pages/SettingsPage'));
const AuditLogsPage = load(() => import('./pages/AuditLogsPage'));

/** Lazy page wrapped in Suspense and a permission gate. */
const guard = (perms: string[], node: ReactNode) => (
  <RequirePermission perms={perms}>
    <Suspense fallback={<LoadingSkeleton variant="table" count={6} />}>{node}</Suspense>
  </RequirePermission>
);

/**
 * Super admin console (/admin/*). SUPER_ADMIN sees everything; SUPPORT_AGENT only Orders and the Support desk
 * (enforced per page by permission, and again by the API).
 */
export const adminRoutes: RouteObject[] = [
  {
    path: '/admin',
    element: (
      <RequireRole roles={['SUPER_ADMIN', 'SUPPORT_AGENT']}>
        <AdminLayout />
      </RequireRole>
    ),
    children: [
      { index: true, element: guard([P.ADMIN_DASHBOARD], <DashboardPage />) },
      { path: 'analytics', element: guard([P.ADMIN_DASHBOARD], <AnalyticsPage />) },
      { path: 'orders', element: guard([P.ORDER_MANAGE_ALL], <OrdersPage />) },
      { path: 'payments', element: guard([P.PAYMENT_RECONCILE], <PaymentsPage />) },
      { path: 'refunds', element: guard([P.REFUND_MANAGE], <RefundsPage />) },
      { path: 'settlements', element: guard([P.SETTLEMENT_MANAGE], <SettlementsPage />) },
      { path: 'approvals', element: guard([P.SHOP_APPROVE, P.RIDER_MANAGE], <ApprovalsPage />) },
      { path: 'users', element: guard([P.USER_MANAGE], <UsersPage />) },
      { path: 'users/:id', element: guard([P.USER_MANAGE], <UserDetailPage />) },
      { path: 'shops', element: guard([P.SHOP_APPROVE], <ShopsPage />) },
      { path: 'shops/:id', element: guard([P.SHOP_APPROVE], <ShopDetailPage />) },
      { path: 'warehouses', element: guard([P.WAREHOUSE_MANAGE], <WarehousesPage />) },
      { path: 'warehouses/:id', element: guard([P.WAREHOUSE_MANAGE], <WarehouseDetailPage />) },
      { path: 'riders', element: guard([P.RIDER_MANAGE], <RidersPage />) },
      { path: 'riders/:userId', element: guard([P.RIDER_MANAGE], <RiderDetailPage />) },
      { path: 'catalogue', element: guard([P.CATALOG_MANAGE], <CataloguePage />) },
      { path: 'catalogue/products/new', element: guard([P.CATALOG_MANAGE], <ProductEditPage />) },
      { path: 'catalogue/products/:id', element: guard([P.CATALOG_MANAGE], <ProductEditPage />) },
      { path: 'marketing', element: guard([P.COUPON_MANAGE], <MarketingPage />) },
      { path: 'zones', element: guard([P.ZONE_MANAGE], <ZonesPage />) },
      { path: 'notifications', element: guard([P.NOTIFICATION_BROADCAST], <NotificationsPage />) },
      { path: 'support', element: guard([P.TICKET_MANAGE], <SupportDeskPage />) },
      { path: 'support/:id', element: guard([P.TICKET_MANAGE], <SupportTicketPage />) },
      { path: 'roles', element: guard([P.ROLE_MANAGE], <RolesPage />) },
      { path: 'settings', element: guard([P.SETTINGS_MANAGE], <SettingsPage />) },
      { path: 'audit', element: guard([P.AUDIT_READ], <AuditLogsPage />) },
      { path: '*', element: <Navigate to="/admin" replace /> },
    ],
  },
];
