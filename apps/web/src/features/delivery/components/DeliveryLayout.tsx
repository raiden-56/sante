import { Suspense } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AppBar, BottomNavigation, BottomNavigationAction, Box, IconButton, Paper, Toolbar, Tooltip, Typography } from '@mui/material';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import TwoWheelerRoundedIcon from '@mui/icons-material/TwoWheelerRounded';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import TranslateIcon from '@mui/icons-material/Translate';
import { useTranslation } from 'react-i18next';
import { setLocale, useAppDispatch, useAppSelector } from '@/app/store';
import { NotificationBell } from '@/shared/components/NotificationBell';
import { LoadingSkeleton } from '@/shared/components/Feedback';
import { useRiderMeQuery } from '../api';

const TABS = [
  { to: '/delivery', key: 'home', icon: <TwoWheelerRoundedIcon /> },
  { to: '/delivery/history', key: 'history', icon: <HistoryRoundedIcon /> },
  { to: '/delivery/earnings', key: 'earnings', icon: <AccountBalanceWalletOutlinedIcon /> },
  { to: '/delivery/profile', key: 'profile', icon: <PersonOutlineRoundedIcon /> },
] as const;

/** Mobile-first rider shell: compact top bar + bottom navigation (hidden inside a task so actions own the bottom). */
export function DeliveryLayout() {
  const { t } = useTranslation('delivery');
  const location = useLocation();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const locale = useAppSelector((s) => s.ui.locale);
  const { data: me } = useRiderMeQuery();
  const inTask = location.pathname.startsWith('/delivery/tasks/');
  const current = TABS.findIndex((tab) => (tab.to === '/delivery' ? location.pathname === '/delivery' || location.pathname === '/delivery/' : location.pathname.startsWith(tab.to)));

  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default', pb: inTask ? 4 : 11 }}>
      <AppBar position="sticky" sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Toolbar sx={{ gap: 1, minHeight: 56 }}>
          {inTask && (
            <IconButton edge="start" aria-label={t('layout.back')} onClick={() => navigate(-1)}>
              <ArrowBackRoundedIcon />
            </IconButton>
          )}
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography fontWeight={700} sx={{ fontFamily: 'Fraunces, serif', color: 'primary.main', lineHeight: 1.1 }}>
              {t('layout.brand')}
            </Typography>
            <Box className="flex items-center gap-1.5">
              <Box
                aria-hidden
                sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: me?.isOnline ? 'success.main' : 'text.disabled' }}
              />
              <Typography variant="caption" color="text.secondary" noWrap>
                {me?.isOnline ? t('layout.online') : t('layout.offline')}
              </Typography>
            </Box>
          </Box>
          <Tooltip title={t('layout.language')}>
            <IconButton aria-label={t('layout.language')} onClick={() => dispatch(setLocale(locale === 'kn' ? 'en' : 'kn'))}>
              <TranslateIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <NotificationBell />
        </Toolbar>
      </AppBar>

      <Box component="main" className="mx-auto w-full max-w-md px-4 pt-4">
        <Suspense fallback={<LoadingSkeleton variant="list" count={3} />}>
          <Outlet />
        </Suspense>
      </Box>

      {!inTask && (
        <Paper
          elevation={0}
          sx={{ position: 'fixed', bottom: 0, left: 0, right: 0, borderTop: 1, borderColor: 'divider', borderRadius: 0, pb: 'env(safe-area-inset-bottom)', zIndex: 10 }}
        >
          <BottomNavigation
            showLabels
            value={current === -1 ? false : current}
            onChange={(_, i: number) => navigate(TABS[i]!.to)}
            component="nav"
            aria-label={t('layout.navLabel')}
            sx={{ height: 64, bgcolor: 'background.paper' }}
          >
            {TABS.map((tab) => (
              <BottomNavigationAction
                key={tab.key}
                label={t(`nav.${tab.key}`)}
                icon={tab.icon}
                sx={{ minWidth: 0, '&.Mui-selected': { color: 'primary.main' }, '& .MuiBottomNavigationAction-label': { fontSize: 12, mt: 0.25 } }}
              />
            ))}
          </BottomNavigation>
        </Paper>
      )}
    </Box>
  );
}
