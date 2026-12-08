import { Box, Chip, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TICKET_CATEGORIES, TICKET_STATUSES, type TicketStatus } from '@santhe/shared';
import { PageHeader } from '@/shared/components/Feedback';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { StatusChip } from '@/shared/components/StatusChip';
import { useOpsAgentsQuery, useOpsTicketsQuery, type AdminTicket } from '../api/opsApi';
import { useListParams } from '../hooks/useListParams';
import { fmtDateTime } from '../utils/format';
import { SearchBox, SelectFilter } from '../components/ops/ui';

const OPEN_STATUSES: TicketStatus[] = ['OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER'];

/** Ticket queue for support agents: status chips with counts, category / assignee filters, search. */
export default function SupportDeskPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const lp = useListParams();
  // Default view: everything still open.
  const statusParam = lp.params.has('status') ? lp.get('status') : OPEN_STATUSES.join(',');
  const selected = new Set((statusParam ?? '').split(',').filter(Boolean));
  const { data, isFetching, error, refetch } = useOpsTicketsQuery({ ...lp.query(['q', 'category', 'assignee']), status: statusParam && statusParam !== 'all' ? statusParam : undefined });
  const { data: agents } = useOpsAgentsQuery();

  const toggleStatus = (s: TicketStatus) => {
    const next = new Set(selected);
    if (next.has(s)) next.delete(s);
    else next.add(s);
    // Keep an explicit empty value so "all statuses" is distinguishable from the default.
    lp.set({ status: next.size ? [...next].join(',') : 'all' });
  };
  const allSelected = statusParam === 'all';

  const columns: Column<AdminTicket>[] = [
    {
      key: 'ticket',
      header: t('supportDesk.ticket'),
      render: (r) => (
        <Box>
          <strong>{r.subject}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {r.ticketNumber} · {r.userName}
            {r.orderNumber ? ` · ${r.orderNumber}` : ''}
          </Typography>
        </Box>
      ),
    },
    { key: 'category', header: t('supportDesk.category'), render: (r) => t(`ticket.categories.${r.category}`), hideOnMobile: true },
    { key: 'assignee', header: t('supportDesk.assignee'), render: (r) => r.assignedToName ?? <Typography variant="body2" color="warning.main" component="span">{t('supportDesk.unassigned')}</Typography> },
    { key: 'status', header: t('common.status'), render: (r) => <StatusChip status={r.status} /> },
    { key: 'updated', header: t('common.updated'), render: (r) => fmtDateTime(r.updatedAt), hideOnMobile: true },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.support')} subtitle={t('supportDesk.subtitle')} />
      <Box className="mb-3 flex flex-wrap gap-1" role="group" aria-label={t('common.status')}>
        <Chip label={t('common.all')} color={allSelected ? 'primary' : 'default'} variant={allSelected ? 'filled' : 'outlined'} onClick={() => lp.set({ status: 'all' })} />
        {TICKET_STATUSES.map((s) => {
          const on = !allSelected && selected.has(s);
          return (
            <Chip
              key={s}
              label={`${t(`status.${s}`, { ns: 'common' })} · ${data?.counts?.[s] ?? 0}`}
              color={on ? 'primary' : 'default'}
              variant={on ? 'filled' : 'outlined'}
              onClick={() => (allSelected ? lp.set({ status: s }) : toggleStatus(s))}
              aria-pressed={on}
            />
          );
        })}
      </Box>
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(r) => navigate(`/admin/support/${r.id}`)}
        emptyTitle={t('supportDesk.empty')}
        emptyBody={t('supportDesk.emptyBody')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} placeholder={t('supportDesk.searchHint')} />
            <SelectFilter label={t('supportDesk.category')} value={lp.get('category')} onChange={(category) => lp.set({ category })} options={TICKET_CATEGORIES.map((c) => ({ value: c, label: t(`ticket.categories.${c}`) }))} />
            <SelectFilter
              label={t('supportDesk.assignee')}
              value={lp.get('assignee')}
              onChange={(assignee) => lp.set({ assignee })}
              options={[{ value: 'me', label: t('supportDesk.mine') }, { value: 'unassigned', label: t('supportDesk.unassigned') }, ...(agents ?? []).map((a) => ({ value: a.id, label: a.fullName }))]}
            />
          </>
        }
      />
    </Box>
  );
}
