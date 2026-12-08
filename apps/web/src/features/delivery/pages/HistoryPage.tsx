import { Link as RouterLink } from 'react-router-dom';
import { Box, Card, CardActionArea, CardContent, Stack, Typography } from '@mui/material';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useAssignmentsQuery } from '../api';
import { useFormatDate } from '../hooks';

export function HistoryPage() {
  const { t } = useTranslation('delivery');
  const fmt = useFormatDate();
  const q = useAssignmentsQuery('history');

  return (
    <Stack spacing={1.5}>
      <Typography variant="h2" component="h1">
        {t('history.title')}
      </Typography>
      {q.isLoading ? (
        <LoadingSkeleton variant="list" count={5} />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data?.length ? (
        <EmptyState icon={<HistoryRoundedIcon fontSize="inherit" />} title={t('history.emptyTitle')} body={t('history.emptyBody')} />
      ) : (
        q.data.map((a) => (
          <Card key={a.id}>
            <CardActionArea component={RouterLink} to={`/delivery/tasks/${a.id}`}>
              <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
                <Box className="flex items-center justify-between gap-2">
                  <Typography fontWeight={700}>#{a.order.orderNumber}</Typography>
                  <StatusChip status={a.status} />
                </Box>
                <Typography variant="body2" color="text.secondary" noWrap>
                  {a.order.source.name} → {a.order.address.city}
                </Typography>
                <Box className="mt-1 flex items-center justify-between">
                  <Typography variant="caption" color="text.secondary">
                    {fmt(a.offeredAt)}
                  </Typography>
                  {a.status === 'DELIVERED' && <Typography fontWeight={700}>{formatINR(a.earningPaise)}</Typography>}
                </Box>
              </CardContent>
            </CardActionArea>
          </Card>
        ))
      )}
    </Stack>
  );
}
