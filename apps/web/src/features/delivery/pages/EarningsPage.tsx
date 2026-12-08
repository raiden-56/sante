import { Alert, Box, Card, CardContent, Chip, Divider, Stack, Typography } from '@mui/material';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useAssignmentsQuery, useEarningsQuery } from '../api';
import { useFormatDate } from '../hooks';

export function EarningsPage() {
  const { t } = useTranslation('delivery');
  const fmt = useFormatDate();
  const q = useEarningsQuery();
  const history = useAssignmentsQuery('history');
  const numbers = new Map((history.data ?? []).map((a) => [a.order.id, a.order.orderNumber]));

  if (q.isLoading) return <LoadingSkeleton variant="list" count={4} />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const e = q.data;

  return (
    <Stack spacing={2}>
      <Typography variant="h2" component="h1">
        {t('earnings.title')}
      </Typography>
      <Box className="grid grid-cols-2 gap-3">
        <Box className="col-span-2">
          <DashboardCard label={t('earnings.today')} value={formatINR(e.todayPaise)} hint={t('earnings.deliveries', { count: e.todayDeliveries })} />
        </Box>
        <DashboardCard label={t('earnings.week')} value={formatINR(e.weekPaise)} hint={t('earnings.deliveries', { count: e.weekDeliveries })} />
        <DashboardCard label={t('earnings.total')} value={formatINR(e.totalPaise)} hint={t('earnings.deliveries', { count: e.totalDeliveries })} />
      </Box>

      <Card sx={{ borderColor: e.cashInHandPaise > 0 ? 'warning.main' : undefined }}>
        <CardContent>
          <Typography variant="body2" color="text.secondary">
            {t('earnings.cashInHand')}
          </Typography>
          <Typography variant="h3" component="p" sx={{ fontFamily: 'Inter, sans-serif', color: e.cashInHandPaise > 0 ? 'warning.main' : 'text.primary' }}>
            {formatINR(e.cashInHandPaise)}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {e.cashInHandPaise > 0 ? t('earnings.cashHint') : t('earnings.noCash')}
          </Typography>
        </CardContent>
      </Card>

      <Alert severity="info" variant="outlined">
        {t('earnings.payoutNote')}
      </Alert>

      <Card>
        <CardContent sx={{ pb: 1 }}>
          <Typography variant="h5">{t('earnings.recent')}</Typography>
        </CardContent>
        {e.recent.length === 0 ? (
          <EmptyState icon={<AccountBalanceWalletOutlinedIcon fontSize="inherit" />} title={t('earnings.emptyTitle')} body={t('earnings.emptyBody')} />
        ) : (
          <Stack divider={<Divider />}>
            {e.recent.map((r) => (
              <Box key={r.orderId} className="flex items-center justify-between gap-2 px-4 py-2.5">
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={600} noWrap>
                    {numbers.has(r.orderId) ? `#${numbers.get(r.orderId)}` : t('earnings.delivery')}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {fmt(r.createdAt)}
                  </Typography>
                </Box>
                <Box className="flex items-center gap-2">
                  <Chip size="small" variant="outlined" color={r.isPaidOut ? 'success' : 'default'} label={r.isPaidOut ? t('earnings.paidOut') : t('earnings.pending')} />
                  <Typography fontWeight={700}>{formatINR(r.totalPaise)}</Typography>
                </Box>
              </Box>
            ))}
          </Stack>
        )}
      </Card>
    </Stack>
  );
}
