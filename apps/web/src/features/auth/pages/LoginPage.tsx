import { useState } from 'react';
import { Link as RouterLink, Navigate, useSearchParams } from 'react-router-dom';
import { Box, Divider, Link, Stack, Tab, Tabs, Typography } from '@mui/material';
import SmartphoneOutlinedIcon from '@mui/icons-material/SmartphoneOutlined';
import MailOutlineIcon from '@mui/icons-material/MailOutline';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/app/store';
import { AuthLayout } from '../components/AuthLayout';
import { EmailSignIn, OtpSignIn, PasskeyButton } from '../components/SignInMethods';
import { useCompleteSignIn, webAuthnSupported } from '../hooks';
import { postSignInPath } from '../utils';

export function LoginPage() {
  const { t } = useTranslation('auth');
  const [tab, setTab] = useState<'otp' | 'email'>('otp');
  const complete = useCompleteSignIn();
  const { user, ready } = useAppSelector((s) => s.auth);
  const [params] = useSearchParams();

  // Already signed in (e.g. silent refresh succeeded): go where the user was heading.
  if (ready && user) return <Navigate to={postSignInPath(user.roles, params.get('next'))} replace />;

  const registerHref = params.get('next') ? `/register?next=${encodeURIComponent(params.get('next')!)}` : '/register';

  return (
    <AuthLayout title={t('login.title')} subtitle={t('login.subtitle')}>
      <Stack spacing={2.5}>
        {webAuthnSupported() && (
          <>
            <PasskeyButton onSignedIn={complete} />
            <Divider>
              <Typography variant="caption" color="text.secondary">
                {t('login.or')}
              </Typography>
            </Divider>
          </>
        )}

        <Box>
          <Tabs
            value={tab}
            onChange={(_, v: 'otp' | 'email') => setTab(v)}
            variant="fullWidth"
            aria-label={t('login.title')}
            sx={{ mb: 2.5, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="otp" icon={<SmartphoneOutlinedIcon fontSize="small" />} iconPosition="start" label={t('login.tabs.otp')} id="tab-otp" aria-controls="panel-otp" />
            <Tab value="email" icon={<MailOutlineIcon fontSize="small" />} iconPosition="start" label={t('login.tabs.email')} id="tab-email" aria-controls="panel-email" />
          </Tabs>
          <Box role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
            {tab === 'otp' ? <OtpSignIn onSignedIn={complete} /> : <EmailSignIn onSignedIn={complete} />}
          </Box>
        </Box>

        <Typography variant="body2" color="text.secondary" align="center">
          {t('login.noAccount')}{' '}
          <Link component={RouterLink} to={registerHref} fontWeight={600}>
            {t('login.createAccount')}
          </Link>
        </Typography>
        {webAuthnSupported() && (
          <Typography variant="caption" color="text.secondary" align="center">
            {t('login.privacy')}
          </Typography>
        )}
      </Stack>
    </AuthLayout>
  );
}
