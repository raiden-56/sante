import { Navigate, createBrowserRouter, type RouteObject } from 'react-router-dom';
import { authRoutes } from '@/features/auth/routes';
import { customerRoutes } from '@/features/customer/routes';
import { retailerRoutes } from '@/features/retailer/routes';
import { warehouseRoutes } from '@/features/warehouse/routes';
import { deliveryRoutes } from '@/features/delivery/routes';
import { adminRoutes } from '@/features/admin/routes';
import { NotFoundPage, RouteErrorPage } from '@/shared/components/ErrorPages';
import { DEMO } from '@/demo/config';
import { GuestPage } from '@/demo/GuestPage';

/**
 * URL map
 *   /login, /register, /forgot-password, /reset-password     auth
 *   /, /search, /c/:slug, /p/:slug, /shops/:id, /cart, /checkout, /orders, /orders/:id, /account/*   customer
 *   /retailer/*      retailer dashboard (RETAILER)
 *   /warehouse/*     warehouse ops (WAREHOUSE_MANAGER / WAREHOUSE_STAFF)
 *   /delivery/*      rider app (DELIVERY_PARTNER; /delivery/register open to signed-in users)
 *   /admin/*         super admin (SUPER_ADMIN / SUPPORT_AGENT)
 *   /guest           guest-demo role picker (GitHub Pages build only; replaces sign-in there)
 * Each feature's routes.tsx owns its layout element and guards.
 */
const demoRoutes: RouteObject[] = DEMO
  ? [
      { path: '/guest', element: <GuestPage /> },
      { path: '/login', element: <Navigate to="/guest" replace /> },
      { path: '/register', element: <Navigate to="/guest" replace /> },
    ]
  : [];

const routes: RouteObject[] = [
  ...demoRoutes,
  ...(DEMO ? authRoutes.filter((r) => r.path !== '/login' && r.path !== '/register') : authRoutes),
  ...retailerRoutes,
  ...warehouseRoutes,
  ...deliveryRoutes,
  ...adminRoutes,
  ...customerRoutes,
  { path: '*', element: <NotFoundPage /> },
];

// BASE_URL is '/' locally and '/sante/' on GitHub Pages.
const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';

export const router = createBrowserRouter(
  routes.map((r) => ({ ...r, errorElement: r.errorElement ?? <RouteErrorPage /> })),
  { basename },
);

// Development only: lets scripts/demo-recorder.mjs crawls drive navigation from the console.
if (import.meta.env.DEV) (window as unknown as { __router?: typeof router }).__router = router;
