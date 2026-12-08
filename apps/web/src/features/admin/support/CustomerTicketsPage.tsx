import { Box, Button, Card, CardActionArea, CardContent, Pagination, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useOpsMyTicketsQuery } from '../api/opsApi';
import { fmtDateTime } from '../utils/format';

/** Customer: my support tickets (/support). */
export default function CustomerTicketsPage() {
  const { t } = useTranslation('admin');
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const { data, isLoading, isFetching, error, refetch } = useOpsMyTicketsQuery({ page, pageSize: 10 });

  const newButton = (
    <Button component={RouterLink} to="/support/new" variant="contained" startIcon={<AddIcon />}>
      {t('customerSupport.newTicket')}
    </Button>
  );

  return (
    <Box className="mx-auto w-full max-w-3xl">
      <PageHeader title={t('customerSupport.title')} subtitle={t('customerSupport.subtitle')} actions={data?.data.length ? newButton : undefined} />
      {isLoading ? (
        <LoadingSkeleton variant="list" count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} title={t('common.loadError')} />
      ) : !data || data.data.length === 0 ? (
        <Card>
          <EmptyState icon={<SupportAgentOutlinedIcon fontSize="inherit" />} title={t('customerSupport.emptyTitle')} body={t('customerSupport.emptyBody')} action={newButton} />
        </Card>
      ) : (
        <Stack spacing={1.5} sx={{ opacity: isFetching ? 0.7 : 1 }}>
          {data.data.map((tk) => {
            const last = tk.messages[0];
            return (
              <Card key={tk.id}>
                <CardActionArea component={RouterLink} to={`/support/${tk.id}`}>
                  <CardContent>
                    <Box className="flex items-start justify-between gap-2">
                      <Box sx={{ minWidth: 0 }}>
                        <Typography fontWeight={600} noWrap>
                          {tk.subject}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {tk.ticketNumber} · {t(`ticket.categories.${tk.category}`)}
                          {tk.orderNumber ? ` · ${tk.orderNumber}` : ''}
                        </Typography>
                      </Box>
                      <StatusChip status={tk.status} />
                    </Box>
                    {last && (
                      <Typography variant="body2" color="text.secondary" sx={{ mt: 1, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        <strong>{last.authorName}:</strong> {last.body}
                      </Typography>
                    )}
                    <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
                      {t('customerSupport.updated', { when: fmtDateTime(tk.updatedAt) })}
                    </Typography>
                  </CardContent>
                </CardActionArea>
              </Card>
            );
          })}
          {data.meta.totalPages > 1 && (
            <Pagination
              sx={{ alignSelf: 'center' }}
              count={data.meta.totalPages}
              page={page}
              onChange={(_, p) => setParams(p > 1 ? { page: String(p) } : {})}
            />
          )}
        </Stack>
      )}
    </Box>
  );
}
