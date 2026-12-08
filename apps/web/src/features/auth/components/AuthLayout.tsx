import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Card, CardContent, Link, Stack, Typography } from '@mui/material';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { setLocale, useAppDispatch, useAppSelector } from '@/app/store';
import { tokens } from '@/app/theme';

/**
 * Brand-forward frame for every auth screen: a forest-green story panel on wide screens,
 * a compact logo header on phones, and the form on a white card over cream.
 */
export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { t } = useTranslation('auth');
  const { t: tc } = useTranslation();
  const dispatch = useAppDispatch();
  const locale = useAppSelector((s) => s.ui.locale);

  return (
    <Box className="flex min-h-dvh" sx={{ bgcolor: 'background.default' }}>
      <Box
        component="aside"
        className="hidden flex-col justify-between p-10 lg:flex lg:w-[44%] xl:w-[40%]"
        sx={{ bgcolor: tokens.green[800], color: tokens.cream[100] }}
      >
        <Box className="flex items-center gap-3">
          <Box component="img" src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" width={44} height={44} sx={{ borderRadius: 1 }} />
          <Typography variant="h3" component="span" sx={{ color: 'inherit' }}>
            {tc('appName')}
          </Typography>
        </Box>
        <Box sx={{ maxWidth: 440 }}>
          <Typography variant="h1" component="p" sx={{ color: 'inherit', fontSize: '2.4rem', lineHeight: 1.15, mb: 2 }}>
            {t('brand.headline')}
          </Typography>
          <Typography sx={{ color: tokens.green[100], mb: 4 }}>{t('brand.body')}</Typography>
          <Stack spacing={1.75} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
            {[
              { icon: <PlaceOutlinedIcon fontSize="small" />, text: t('brand.points.local') },
              { icon: <VerifiedOutlinedIcon fontSize="small" />, text: t('brand.points.honest') },
              { icon: <FingerprintIcon fontSize="small" />, text: t('brand.points.secure') },
            ].map((p) => (
              <Box component="li" key={p.text} className="flex items-start gap-3">
                <Box sx={{ color: tokens.orange[500], mt: '2px' }} aria-hidden>
                  {p.icon}
                </Box>
                <Typography variant="body2" sx={{ color: tokens.cream[100] }}>
                  {p.text}
                </Typography>
              </Box>
            ))}
          </Stack>
        </Box>
        <Typography variant="caption" sx={{ color: tokens.green[100] }}>
          {tc('tagline')}
        </Typography>
      </Box>

      <Box component="main" className="flex flex-1 flex-col items-center px-4 py-6 sm:py-10">
        <Box className="flex w-full max-w-[440px] items-center justify-between">
          <Box component={RouterLink} to="/" className="flex items-center gap-2 lg:invisible" sx={{ color: 'primary.main', textDecoration: 'none' }}>
            <Box component="img" src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" width={36} height={36} sx={{ borderRadius: 1 }} />
            <Typography variant="h3" component="span" sx={{ color: 'primary.main' }}>
              {tc('appName')}
            </Typography>
          </Box>
          <Button
            size="small"
            variant="text"
            onClick={() => dispatch(setLocale(locale === 'en' ? 'kn' : 'en'))}
            aria-label={tc('language')}
            lang={locale === 'en' ? 'kn' : 'en'}
          >
            {t('brand.language')}
          </Button>
        </Box>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="mt-6 w-full max-w-[440px] sm:mt-10"
        >
          <Card>
            <CardContent sx={{ p: { xs: 2.5, sm: 4 } }}>
              <Typography variant="h2" component="h1" sx={{ mb: 0.75 }}>
                {title}
              </Typography>
              {subtitle && (
                <Typography color="text.secondary" variant="body2" sx={{ mb: 3 }}>
                  {subtitle}
                </Typography>
              )}
              {children}
            </CardContent>
          </Card>
        </motion.div>

        <Box className="mt-6 flex w-full max-w-[440px] flex-wrap justify-center gap-x-6 gap-y-2">
          <Link component={RouterLink} to="/retailer/register" underline="hover" className="inline-flex items-center gap-1.5" variant="body2">
            <StorefrontOutlinedIcon fontSize="small" aria-hidden />
            {t('brand.sell')}
          </Link>
          <Link component={RouterLink} to="/delivery/register" underline="hover" className="inline-flex items-center gap-1.5" variant="body2">
            <TwoWheelerOutlinedIcon fontSize="small" aria-hidden />
            {t('brand.deliver')}
          </Link>
        </Box>
      </Box>
    </Box>
  );
}
