import { useState, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Card, List, ListItemButton, ListItemText, Pagination } from '@mui/material';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/app/store';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { Money } from '@/shared/components/Money';
import { StatusChip } from '@/shared/components/StatusChip';
import { AccountPage } from '../../components/AccountPage';
import { useMyPaymentsQuery } from '../../api';
import { formatDateTime } from '../../utils';

export function PaymentsPage() {
  const { t } = useTranslation('auth');
  const locale = useAppSelector((s) => s.ui.locale);
  const [page, setPage] = useState(1);
  const q = useMyPaymentsQuery({ page });

  let content: ReactNode;
  if (q.isLoading) content = <LoadingSkeleton count={4} />;
  else if (q.isError) content = <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  else if (!q.data?.data.length) {
    content = <EmptyState icon={<PaymentsOutlinedIcon fontSize="inherit" />} title={t('payments.empty')} body={t('payments.emptyBody')} />;
  } else {
    content = (
      <>
        <Card>
          <List disablePadding>
            {q.data.data.map((p, i) => (
              <ListItemButton
                key={p.id}
                component={RouterLink}
                to={`/orders/${p.orderId}`}
                divider={i < q.data!.data.length - 1}
                className="flex flex-wrap items-center gap-x-3 gap-y-1"
                sx={{ py: 1.5 }}
              >
                <ListItemText
                  className="min-w-0 flex-1"
                  primary={t('payments.order', { number: p.orderNumber })}
                  secondary={`${p.sourceName} · ${t(`payments.types.${p.type}`)} · ${formatDateTime(p.createdAt, locale)}`}
                  slotProps={{ primary: { fontWeight: 600 }, secondary: { noWrap: true } }}
                />
                <Box className="flex flex-col items-end gap-1">
                  <Money paise={p.amountPaise} />
                  <StatusChip status={p.status} />
                </Box>
              </ListItemButton>
            ))}
          </List>
        </Card>
        {q.data.meta.totalPages > 1 && (
          <Box className="mt-4 flex justify-center">
            <Pagination count={q.data.meta.totalPages} page={page} onChange={(_, p) => setPage(p)} color="primary" />
          </Box>
        )}
      </>
    );
  }

  return (
    <AccountPage title={t('payments.title')} subtitle={t('payments.subtitle')}>
      {content}
    </AccountPage>
  );
}
