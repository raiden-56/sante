import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/shared/components/Feedback';

/** Frame for /account/* sub-pages: back link to the account menu, title, narrow readable column. */
export function AccountPage({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { t } = useTranslation('auth');
  return (
    <Box className="mx-auto w-full max-w-[720px] px-4 pb-24 pt-4 sm:pb-10">
      <Button component={RouterLink} to="/account" startIcon={<ArrowBackIcon />} size="small" sx={{ mb: 1, ml: -1 }}>
        {t('account.back')}
      </Button>
      <PageHeader title={title} subtitle={subtitle} />
      {children}
    </Box>
  );
}
