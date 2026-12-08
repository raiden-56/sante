import type { ComponentType, ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { RequireRole } from '@/shared/components/Guards';
import { useAppSelector } from '@/app/store';
import { lazyNamed, page } from '@/shared/utils/lazyPage';
import { WarehouseGate, WarehouseLayout } from './WarehouseLayout';
import { warehouseHome } from './logic/nav';

const DashboardPage = lazyNamed(() => import('./pages/DashboardPage'), 'DashboardPage');
const InventoryPage = lazyNamed(() => import('./pages/InventoryPage'), 'InventoryPage');
const InwardPage = lazyNamed(() => import('./pages/InwardPage'), 'InwardPage');
const BatchesPage = lazyNamed(() => import('./pages/BatchesPage'), 'BatchesPage');
const DamagedPage = lazyNamed(() => import('./pages/DamagedPage'), 'DamagedPage');
const PickingPage = lazyNamed(() => import('./pages/PickingPage'), 'PickingPage');
const PickOrderPage = lazyNamed(() => import('./pages/PickOrderPage'), 'PickOrderPage');
const DispatchPage = lazyNamed(() => import('./pages/DispatchPage'), 'DispatchPage');
const OrdersPage = lazyNamed(() => import('./pages/OrdersPage'), 'OrdersPage');
const SuppliersPage = lazyNamed(() => import('./pages/SuppliersPage'), 'SuppliersPage');
const PurchaseOrdersPage = lazyNamed(() => import('./pages/PurchaseOrdersPage'), 'PurchaseOrdersPage');
const TransfersPage = lazyNamed(() => import('./pages/TransfersPage'), 'TransfersPage');
const ReportsPage = lazyNamed(() => import('./pages/ReportsPage'), 'ReportsPage');
const QrPage = lazyNamed(() => import('./pages/QrPage'), 'QrPage');

const manager = (C: ComponentType): ReactNode => <WarehouseGate managerOnly>{page(C)}</WarehouseGate>;
const anyStaff = (C: ComponentType): ReactNode => <WarehouseGate>{page(C)}</WarehouseGate>;

/** Managers land on the dashboard; pickers/packers go straight to the pick queue. */
function WarehouseIndex() {
  const roles = useAppSelector((s) => s.auth.user?.roles);
  const home = warehouseHome(roles);
  if (home !== '/warehouse') return <Navigate to={home} replace />;
  return manager(DashboardPage);
}

/** Routes for the warehouse (dark store) area. */
export const warehouseRoutes: RouteObject[] = [
  {
    path: '/warehouse',
    element: (
      <RequireRole roles={['WAREHOUSE_MANAGER', 'WAREHOUSE_STAFF', 'SUPER_ADMIN']}>
        <WarehouseLayout />
      </RequireRole>
    ),
    children: [
      { index: true, element: <WarehouseIndex /> },
      { path: 'picking', element: anyStaff(PickingPage) },
      { path: 'picking/:orderId', element: anyStaff(PickOrderPage) },
      { path: 'dispatch', element: anyStaff(DispatchPage) },
      { path: 'orders', element: anyStaff(OrdersPage) },
      { path: 'inventory', element: manager(InventoryPage) },
      { path: 'inward', element: manager(InwardPage) },
      { path: 'batches', element: manager(BatchesPage) },
      { path: 'damaged', element: manager(DamagedPage) },
      { path: 'purchase-orders', element: manager(PurchaseOrdersPage) },
      { path: 'suppliers', element: manager(SuppliersPage) },
      { path: 'transfers', element: manager(TransfersPage) },
      { path: 'reports', element: manager(ReportsPage) },
      { path: 'qr', element: manager(QrPage) },
      { path: '*', element: <Navigate to="/warehouse" replace /> },
    ],
  },
];
