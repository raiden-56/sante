import { lazy, Suspense, type ReactNode } from 'react';
import type { RouteObject } from 'react-router-dom';
import { RequireAuth } from '@/shared/components/Guards';
import { LoadingSkeleton } from '@/shared/components/Feedback';

const CustomerTicketsPage = lazy(() => import('./support/CustomerTicketsPage'));
const CustomerNewTicketPage = lazy(() => import('./support/CustomerNewTicketPage'));
const CustomerTicketPage = lazy(() => import('./support/CustomerTicketPage'));

const page = (node: ReactNode) => (
  <RequireAuth>
    <Suspense fallback={<LoadingSkeleton variant="list" />}>{node}</Suspense>
  </RequireAuth>
);

/**
 * Customer-facing support routes, mounted inside the customer layout (relative paths):
 *   support         my tickets
 *   support/new     new ticket (?orderId= prefills the order)
 *   support/:id     conversation + reply
 */
export const supportChildRoutes: RouteObject[] = [
  { path: 'support', element: page(<CustomerTicketsPage />) },
  { path: 'support/new', element: page(<CustomerNewTicketPage />) },
  { path: 'support/:id', element: page(<CustomerTicketPage />) },
];
