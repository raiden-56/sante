import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import HourglassTopRoundedIcon from '@mui/icons-material/HourglassTopRounded';
import TwoWheelerRoundedIcon from '@mui/icons-material/TwoWheelerRounded';
import BlockRoundedIcon from '@mui/icons-material/BlockRounded';
import { useTranslation } from 'react-i18next';
import type { AuthResponseDTO } from '@santhe/shared';
import { setCredentials, useAppDispatch, useAppSelector } from '@/app/store';
import { API_BASE, csrfToken } from '@/shared/api/baseApi';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useRiderMeQuery } from '../api';
import { useFormatDate } from '../hooks';
import { RiderShell } from '../components/RiderShell';
import { SuccessMark } from '../components/TaskBits';

/** Application status: pending, rejected (with reason + reapply), suspended, or approved (refresh roles and start). */
export function StatusPage() {
  const { t } = useTranslation('delivery');
  const fmt = useFormatDate();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const me = useRiderMeQuery(undefined, { pollingInterval: 60_000 });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);

  // Roles are granted on approval; a silent token refresh picks up the new DELIVERY_PARTNER role.
  const start = async () => {
    if (user?.roles.includes('DELIVERY_PARTNER')) {
      navigate('/delivery');
      return;
    }
    setRefreshing(true);
    setRefreshError(false);
    try {
      const r = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': csrfToken() } });
      if (!r.ok) throw new Error('refresh failed');
      const data = ((await r.json()) as { data: AuthResponseDTO }).data;
      dispatch(setCredentials(data));
      navigate('/delivery');
    } catch {
      setRefreshError(true);
    } finally {
      setRefreshing(false);
    }
  };

  const body = () => {
    if (me.isLoading) return <LoadingSkeleton variant="detail" />;
    if (me.error) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
    const dp = me.data;
    if (!dp) {
      return (
        <EmptyState
          icon={<TwoWheelerRoundedIcon fontSize="inherit" />}
          title={t('status.notAppliedTitle')}
          body={t('status.notAppliedBody')}
          action={
            <Button variant="contained" component={RouterLink} to="/delivery/register">
              {t('status.apply')}
            </Button>
          }
        />
      );
    }
    if (dp.status === 'APPROVED') {
      return (
        <Card>
          <SuccessMark title={t('status.approvedTitle')} body={t('status.approvedBody')}>
            <Button fullWidth size="large" variant="contained" onClick={() => void start()} disabled={refreshing} sx={{ minHeight: 52 }}>
              {refreshing ? t('common.wait') : t('status.start')}
            </Button>
            {refreshError && (
              <Alert severity="warning" sx={{ mt: 2, textAlign: 'left' }}>
                {t('status.signInAgain')}
              </Alert>
            )}
          </SuccessMark>
        </Card>
      );
    }
    if (dp.status === 'REJECTED' || dp.status === 'SUSPENDED') {
      const rejected = dp.status === 'REJECTED';
      return (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
            <BlockRoundedIcon color="error" sx={{ fontSize: 48 }} />
            <Typography variant="h3">{rejected ? t('status.rejectedTitle') : t('status.suspendedTitle')}</Typography>
            <Alert severity="error" variant="outlined" sx={{ textAlign: 'left', width: '100%' }}>
              <strong>{t('status.reason')}:</strong> {dp.rejectionReason ?? t('status.noReason')}
            </Alert>
            {rejected ? (
              <Button variant="contained" component={RouterLink} to="/delivery/register" sx={{ mt: 1 }}>
                {t('status.reapply')}
              </Button>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {t('status.suspendedBody')}
              </Typography>
            )}
          </CardContent>
        </Card>
      );
    }
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-2 py-8 text-center">
          <HourglassTopRoundedIcon color="warning" sx={{ fontSize: 48 }} />
          <Typography variant="h3">{t('status.pendingTitle')}</Typography>
          <Typography color="text.secondary">{t('status.pendingBody')}</Typography>
          <Typography variant="caption" color="text.secondary">
            {t('status.appliedOn', { date: fmt(dp.createdAt, 'date') })}
          </Typography>
          <Box className="mt-2 w-full text-left">
            <Typography variant="body2">
              {t(`vehicle.${dp.vehicleType}`)} · {dp.vehicleNumber}
            </Typography>
          </Box>
        </CardContent>
      </Card>
    );
  };

  return (
    <RiderShell>
      <Stack spacing={2}>
        <Typography variant="h2" component="h1">
          {t('status.title')}
        </Typography>
        {body()}
      </Stack>
    </RiderShell>
  );
}
