// Must stay the first import: in guest-demo builds it installs the in-browser API before anything fetches.
import './demo/bootstrap';
import { StrictMode, useEffect, useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router-dom';
import { CssBaseline, ThemeProvider } from '@mui/material';
import { MotionConfig } from 'framer-motion';
import './index.css';
import i18n from './app/i18n';
import { buildTheme } from './app/theme';
import { router } from './app/router';
import { store, useAppSelector, useAppDispatch, setCredentials, loggedOut } from './app/store';
import { API_BASE, csrfToken } from './shared/api/baseApi';
import { ToastProvider } from './shared/components/Toast';
import { PwaPrompts } from './shared/components/PwaPrompts';
import { DemoBar } from './demo/DemoBar';
import { useSocketConnection } from './shared/hooks/useSocket';
import type { AuthResponseDTO } from '@santhe/shared';

/**
 * Silent sign-in from the refresh cookie, exactly once per page load.
 * Refresh tokens are single-use (rotated), so two concurrent refreshes – e.g. React StrictMode
 * running effects twice in development – would make the second one fail and sign the user out.
 */
let bootstrapRefresh: Promise<AuthResponseDTO | null> | null = null;
function refreshOnce() {
  bootstrapRefresh ??= fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': csrfToken() } })
    .then(async (r) => (r.ok ? ((await r.json()) as { data: AuthResponseDTO }).data : null))
    .catch(() => null);
  return bootstrapRefresh;
}

function useBootstrapAuth() {
  const dispatch = useAppDispatch();
  useEffect(() => {
    void refreshOnce().then((data) => dispatch(data ? setCredentials(data) : loggedOut()));
  }, [dispatch]);
}

function Root() {
  const mode = useAppSelector((s) => s.ui.themeMode);
  const locale = useAppSelector((s) => s.ui.locale);
  const theme = useMemo(() => buildTheme(mode), [mode]);
  useBootstrapAuth();
  useSocketConnection();
  useEffect(() => {
    if (i18n.language !== locale) void i18n.changeLanguage(locale);
  }, [locale]);
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {/* reducedMotion="user" makes every Framer Motion animation respect prefers-reduced-motion */}
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <RouterProvider router={router} />
          <PwaPrompts />
          <DemoBar />
        </ToastProvider>
      </MotionConfig>
    </ThemeProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Provider store={store}>
      <Root />
    </Provider>
  </StrictMode>,
);
