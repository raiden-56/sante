import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Box, CircularProgress } from '@mui/material';
import type { RoleCode } from '@santhe/shared';
import { useAppSelector } from '@/app/store';

function FullPageSpinner() {
  return (
    <Box className="flex min-h-[60vh] items-center justify-center" role="status" aria-label="Loading">
      <CircularProgress />
    </Box>
  );
}

/** Waits for the silent refresh, then redirects anonymous users to /login?next=… */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, ready } = useAppSelector((s) => s.auth);
  const location = useLocation();
  if (!ready) return <FullPageSpinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <>{children}</>;
}

/**
 * UI-level role gate. The API enforces the same rules – this only avoids showing screens that would 403.
 */
export function RequireRole({ roles, children, fallback }: { roles: RoleCode[]; children: ReactNode; fallback?: ReactNode }) {
  const user = useAppSelector((s) => s.auth.user);
  return (
    <RequireAuth>
      {user && roles.some((r) => user.roles.includes(r)) ? (
        children
      ) : (
        fallback ?? <Navigate to="/" replace />
      )}
    </RequireAuth>
  );
}

export function useHasRole(...roles: RoleCode[]) {
  const user = useAppSelector((s) => s.auth.user);
  return !!user && roles.some((r) => user.roles.includes(r));
}

export function useCan(permission: string) {
  const user = useAppSelector((s) => s.auth.user);
  return !!user?.permissions.includes(permission);
}
