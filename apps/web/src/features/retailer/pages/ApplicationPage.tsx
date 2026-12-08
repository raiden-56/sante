import { useState } from 'react';
import { Link as RouterLink, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Typography } from '@mui/material';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import { useTranslation } from 'react-i18next';
import type { AuthResponseDTO } from '@santhe/shared';
import { setCredentials, useAppDispatch } from '@/app/store';
import { API_BASE, baseApi, csrfToken } from '@/shared/api/baseApi';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useRetailerApplicationsQuery } from '../api';

/** Status of the caller's shop applications. Works before approval (any signed-in user). */
export function ApplicationPage() {
  const { t, i18n } = useTranslation('retailer');
  const { data, isLoading, error, refetch, isFetching } = useRetailerApplicationsQuery(undefined, { refetchOnMountOrArgChange: true });
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  /** Approval grants the RETAILER role server-side; a silent refresh picks it up before entering the dashboard. */
  const goToDashboard = async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const res = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': csrfToken() } });
      if (!res.ok) throw new Error(String(res.status));
      const json = (await res.json()) as { data: AuthResponseDTO };
      dispatch(setCredentials(json.data));
      dispatch(baseApi.util.invalidateTags([{ type: 'Shop', id: 'MINE' }]));
      navigate('/retailer');
    } catch {
      setRefreshError(t('application.refreshFailed'));
    } finally {
      setRefreshing(false);
    }
  };

  const date = (iso: string) => new Date(iso).toLocaleDateString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <Box className="mx-auto w-full max-w-3xl px-4 py-6 sm:py-10">
        <PageHeader
          title={t('application.title')}
          subtitle={t('application.subtitle')}
          actions={
            <>
              <Button onClick={() => void refetch()} disabled={isFetching}>
                {t('common.refresh')}
              </Button>
              {data && data.length > 0 && (
                <Button component={RouterLink} to="/retailer/register" variant="outlined">
                  {t('application.registerAnother')}
                </Button>
              )}
            </>
          }
        />
        {isLoading && <LoadingSkeleton variant="list" count={2} />}
        {error && <ErrorState error={error} onRetry={() => void refetch()} />}
        {data && data.length === 0 && (
          <Card>
            <EmptyState
              icon={<StorefrontOutlinedIcon fontSize="inherit" />}
              title={t('application.empty')}
              body={t('application.emptyBody')}
              action={
                <Button component={RouterLink} to="/retailer/register" variant="contained" size="large">
                  {t('application.register')}
                </Button>
              }
            />
          </Card>
        )}
        {refreshError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {refreshError}
          </Alert>
        )}
        <Box className="flex flex-col gap-3">
          {data?.map((a) => (
            <Card key={a.id}>
              <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Box className="flex flex-wrap items-start justify-between gap-2">
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h4" sx={{ wordBreak: 'break-word' }}>
                      {a.name}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      {t(`categories.${a.category}`)} · {t('application.code')} {a.code}
                      {a.zoneName ? ` · ${a.zoneName}` : ''}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {t('application.submitted', { date: date(a.updatedAt) })}
                    </Typography>
                  </Box>
                  <StatusChip status={a.status} />
                </Box>
                {a.status === 'PENDING' && <Alert severity="info">{t('application.pendingBody')}</Alert>}
                {a.status === 'REJECTED' && (
                  <Alert
                    severity="error"
                    action={
                      <Button color="inherit" size="small" component={RouterLink} to={`/retailer/register?resubmit=${a.id}`}>
                        {t('application.editResubmit')}
                      </Button>
                    }
                  >
                    <strong>{t('application.rejectedTitle')}</strong> {a.rejectionReason ?? t('application.noReason')}
                  </Alert>
                )}
                {a.status === 'SUSPENDED' && <Alert severity="warning">{t('application.suspendedBody')}</Alert>}
                {a.status === 'APPROVED' && (
                  <Box className="flex flex-wrap items-center justify-between gap-2">
                    <Typography variant="body2" color="success.main">
                      {t('application.approvedBody')}
                    </Typography>
                    <Button variant="contained" onClick={() => void goToDashboard()} disabled={refreshing}>
                      {refreshing ? t('application.refreshing') : t('application.goDashboard')}
                    </Button>
                  </Box>
                )}
              </CardContent>
            </Card>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
