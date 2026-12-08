import { Card, CardContent, Stack, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import { useTranslation } from 'react-i18next';
import { setLocale, setThemeMode, setUser, useAppDispatch, useAppSelector } from '@/app/store';
import { AccountPage } from '../../components/AccountPage';
import { useUpdateProfileMutation } from '../../api';

export function LanguagePage() {
  const { t } = useTranslation('auth');
  const dispatch = useAppDispatch();
  const { locale, themeMode } = useAppSelector((s) => s.ui);
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const [saveProfile] = useUpdateProfileMutation();

  const changeLocale = (next: 'en' | 'kn' | null) => {
    if (!next || next === locale) return;
    dispatch(setLocale(next));
    // Remember the choice on the account too, so notifications and other devices use it.
    if (signedIn) {
      void saveProfile({ locale: next })
        .unwrap()
        .then((u) => dispatch(setUser(u)))
        .catch(() => undefined);
    }
  };

  return (
    <AccountPage title={t('language.title')} subtitle={t('language.subtitle')}>
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Stack spacing={3}>
            <div>
              <Typography variant="h5" component="h2" id="lang-label" sx={{ mb: 1.5 }}>
                {t('language.language')}
              </Typography>
              <ToggleButtonGroup
                exclusive
                fullWidth
                color="primary"
                value={locale}
                onChange={(_, v: 'en' | 'kn' | null) => changeLocale(v)}
                aria-labelledby="lang-label"
              >
                <ToggleButton value="en" lang="en">
                  {t('language.english')}
                </ToggleButton>
                <ToggleButton value="kn" lang="kn">
                  {t('language.kannada')}
                </ToggleButton>
              </ToggleButtonGroup>
            </div>
            <div>
              <Typography variant="h5" component="h2" id="theme-label" sx={{ mb: 1.5 }}>
                {t('language.theme')}
              </Typography>
              <ToggleButtonGroup
                exclusive
                fullWidth
                color="primary"
                value={themeMode}
                onChange={(_, v: 'light' | 'dark' | null) => v && dispatch(setThemeMode(v))}
                aria-labelledby="theme-label"
              >
                <ToggleButton value="light" className="gap-2">
                  <LightModeOutlinedIcon fontSize="small" aria-hidden />
                  {t('language.light')}
                </ToggleButton>
                <ToggleButton value="dark" className="gap-2">
                  <DarkModeOutlinedIcon fontSize="small" aria-hidden />
                  {t('language.dark')}
                </ToggleButton>
              </ToggleButtonGroup>
            </div>
          </Stack>
        </CardContent>
      </Card>
    </AccountPage>
  );
}
