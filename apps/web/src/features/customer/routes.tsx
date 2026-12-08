import { lazy, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { accountChildRoutes } from '@/features/auth/accountRoutes';
import { supportChildRoutes } from '@/features/admin/supportRoutes';
import { RequireAuth } from '@/shared/components/Guards';
import { CustomerLayout } from './components/CustomerLayout';

// Pages are code-split; CustomerLayout wraps the outlet in <Suspense>.
const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const CategoriesPage = lazy(() => import('./pages/BrowsePages').then((m) => ({ default: m.CategoriesPage })));
const CategoryPage = lazy(() => import('./pages/BrowsePages').then((m) => ({ default: m.CategoryPage })));
const SearchPage = lazy(() => import('./pages/BrowsePages').then((m) => ({ default: m.SearchPage })));
const ShopsPage = lazy(() => import('./pages/BrowsePages').then((m) => ({ default: m.ShopsPage })));
const ShopPage = lazy(() => import('./pages/BrowsePages').then((m) => ({ default: m.ShopPage })));
const ProductPage = lazy(() => import('./pages/ProductPage').then((m) => ({ default: m.ProductPage })));
const CartPage = lazy(() => import('./pages/CartPage').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage').then((m) => ({ default: m.CheckoutPage })));
const PaymentPage = lazy(() => import('./pages/OrderPages').then((m) => ({ default: m.PaymentPage })));
const OrdersPage = lazy(() => import('./pages/OrderPages').then((m) => ({ default: m.OrdersPage })));
const OrderDetailPage = lazy(() => import('./pages/OrderPages').then((m) => ({ default: m.OrderDetailPage })));
const AddressesPage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.AddressesPage })));
const SavedPage = lazy(() => import('./pages/AccountPages').then((m) => ({ default: m.SavedPage })));

const authed = (el: ReactNode) => <RequireAuth>{el}</RequireAuth>;

/**
 * Customer storefront. Paths:
 *   /, /categories, /c/:slug, /search, /p/:slug, /shops, /shops/:id, /cart,
 *   /checkout/:cartId, /orders, /orders/:id, /orders/:id/pay, /account/addresses, /account/saved,
 *   plus account (auth feature) and support (admin feature) child routes inside the same layout.
 */
export const customerRoutes: RouteObject[] = [
  {
    path: '/',
    element: <CustomerLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'categories', element: <CategoriesPage /> },
      { path: 'c/:slug', element: <CategoryPage /> },
      { path: 'search', element: <SearchPage /> },
      { path: 'p/:slug', element: <ProductPage /> },
      { path: 'shops', element: <ShopsPage /> },
      { path: 'shops/:id', element: <ShopPage /> },
      { path: 'cart', element: <CartPage /> },
      { path: 'checkout/:cartId', element: authed(<CheckoutPage />) },
      { path: 'orders', element: authed(<OrdersPage />) },
      { path: 'orders/:id', element: authed(<OrderDetailPage />) },
      { path: 'orders/:id/pay', element: authed(<PaymentPage />) },
      { path: 'account/addresses', element: authed(<AddressesPage />) },
      { path: 'account/saved', element: authed(<SavedPage />) },
      ...accountChildRoutes,
      ...supportChildRoutes,
    ],
  },
];
