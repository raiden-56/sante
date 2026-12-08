import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, type RouteObject } from 'react-router-dom';
import { Box } from '@mui/material';
import { RequireAuth, RequireRole } from '@/shared/components/Guards';
import { LoadingSkeleton } from '@/shared/components/Feedback';
import { DeliveryLayout } from './components/DeliveryLayout';

const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const TaskPage = lazy(() => import('./pages/TaskPage').then((m) => ({ default: m.TaskPage })));
const PaymentPage = lazy(() => import('./pages/PaymentPage').then((m) => ({ default: m.PaymentPage })));
const HandoverPage = lazy(() => import('./pages/HandoverPage').then((m) => ({ default: m.HandoverPage })));
const HistoryPage = lazy(() => import('./pages/HistoryPage').then((m) => ({ default: m.HistoryPage })));
const EarningsPage = lazy(() => import('./pages/EarningsPage').then((m) => ({ default: m.EarningsPage })));
const ProfilePage = lazy(() => import('./pages/ProfilePage').then((m) => ({ default: m.ProfilePage })));
const RegisterPage = lazy(() => import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const StatusPage = lazy(() => import('./pages/StatusPage').then((m) => ({ default: m.StatusPage })));

const page = (node: ReactNode) => (
  <Suspense
    fallback={
      <Box className="mx-auto max-w-md p-4">
        <LoadingSkeleton variant="detail" />
      </Box>
    }
  >
    {node}
  </Suspense>
);

/**
 * Rider app.
 *   /delivery/register, /delivery/status   any signed-in user (apply, see application status)
 *   /delivery, /delivery/history|earnings|profile, /delivery/tasks/:assignmentId[/payment|/handover]   DELIVERY_PARTNER
 * Users without the rider role are sent to the status page, which offers to apply.
 */
export const deliveryRoutes: RouteObject[] = [
  { path: '/delivery/register', element: <RequireAuth>{page(<RegisterPage />)}</RequireAuth> },
  { path: '/delivery/status', element: <RequireAuth>{page(<StatusPage />)}</RequireAuth> },
  {
    path: '/delivery',
    element: (
      <RequireRole roles={['DELIVERY_PARTNER']} fallback={<Navigate to="/delivery/status" replace />}>
        <DeliveryLayout />
      </RequireRole>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: 'history', element: <HistoryPage /> },
      { path: 'earnings', element: <EarningsPage /> },
      { path: 'profile', element: <ProfilePage /> },
      { path: 'tasks/:assignmentId', element: <TaskPage /> },
      { path: 'tasks/:assignmentId/payment', element: <PaymentPage /> },
      { path: 'tasks/:assignmentId/handover', element: <HandoverPage /> },
      { path: '*', element: <Navigate to="/delivery" replace /> },
    ],
  },
];
