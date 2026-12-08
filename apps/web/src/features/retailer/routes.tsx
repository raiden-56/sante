import { Navigate, type RouteObject } from 'react-router-dom';
import { RequireAuth, RequireRole } from '@/shared/components/Guards';
import { lazyNamed, page } from '@/shared/utils/lazyPage';

const RetailerLayout = lazyNamed(() => import('./components/RetailerLayout'), 'RetailerLayout');
const ApplicationPage = lazyNamed(() => import('./pages/ApplicationPage'), 'ApplicationPage');
const DashboardPage = lazyNamed(() => import('./pages/DashboardPage'), 'DashboardPage');
const EarningsPage = lazyNamed(() => import('./pages/EarningsPage'), 'EarningsPage');
const InventoryPage = lazyNamed(() => import('./pages/InventoryPage'), 'InventoryPage');
const OrdersPage = lazyNamed(() => import('./pages/OrdersPage'), 'OrdersPage');
const PaymentsPage = lazyNamed(() => import('./pages/PaymentsPage'), 'PaymentsPage');
const ProductsPage = lazyNamed(() => import('./pages/ProductsPage'), 'ProductsPage');
const ReconcilePage = lazyNamed(() => import('./pages/ReconcilePage'), 'ReconcilePage');
const RegisterPage = lazyNamed(() => import('./pages/RegisterPage'), 'RegisterPage');
const ReportsPage = lazyNamed(() => import('./pages/ReportsPage'), 'ReportsPage');
const SettingsPage = lazyNamed(() => import('./pages/SettingsPage'), 'SettingsPage');

/**
 * Retailer area.
 *   /retailer/register, /retailer/application   any signed-in user (shop onboarding)
 *   /retailer/*                                  RETAILER (approved shop owners)
 * Signed-in users without the RETAILER role are sent to their application status page.
 */
export const retailerRoutes: RouteObject[] = [
  { path: '/retailer/register', element: <RequireAuth>{page(RegisterPage)}</RequireAuth> },
  { path: '/retailer/application', element: <RequireAuth>{page(ApplicationPage)}</RequireAuth> },
  {
    path: '/retailer',
    element: (
      <RequireRole roles={['RETAILER', 'SUPER_ADMIN']} fallback={<Navigate to="/retailer/application" replace />}>
        {page(RetailerLayout)}
      </RequireRole>
    ),
    children: [
      { index: true, element: page(DashboardPage) },
      { path: 'orders', element: page(OrdersPage) },
      { path: 'products', element: page(ProductsPage) },
      { path: 'inventory', element: page(InventoryPage) },
      { path: 'inventory/count', element: page(ReconcilePage) },
      { path: 'payments', element: page(PaymentsPage) },
      { path: 'earnings', element: page(EarningsPage) },
      { path: 'reports', element: page(ReportsPage) },
      { path: 'settings', element: page(SettingsPage) },
      { path: '*', element: <Navigate to="/retailer" replace /> },
    ],
  },
];
