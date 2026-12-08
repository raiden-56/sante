import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { AppBar, Box, IconButton, Toolbar, Tooltip, Typography } from '@mui/material';
import TranslateIcon from '@mui/icons-material/Translate';
import { useTranslation } from 'react-i18next';
import { setLocale, useAppDispatch, useAppSelector } from '@/app/store';

/** Minimal shell for onboarding screens (register / application status) – no bottom navigation yet. */
export function RiderShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation('delivery');
  const dispatch = useAppDispatch();
  const locale = useAppSelector((s) => s.ui.locale);
  return (
    <Box sx={{ minHeight: '100dvh', bgcolor: 'background.default', pb: 4 }}>
      <AppBar position="sticky" sx={{ borderBottom: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Toolbar sx={{ gap: 1, minHeight: 56 }}>
          <Typography
            component={RouterLink}
            to="/"
            fontWeight={700}
            sx={{ flex: 1, fontFamily: 'Fraunces, serif', color: 'primary.main', textDecoration: 'none' }}
          >
            {t('layout.brand')}
          </Typography>
          <Tooltip title={t('layout.language')}>
            <IconButton aria-label={t('layout.language')} onClick={() => dispatch(setLocale(locale === 'kn' ? 'en' : 'kn'))}>
              <TranslateIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Toolbar>
      </AppBar>
      <Box component="main" className="mx-auto w-full max-w-md px-4 pt-4">
        {children}
      </Box>
    </Box>
  );
}
