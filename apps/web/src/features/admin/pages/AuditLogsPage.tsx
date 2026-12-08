import { Box, Drawer, IconButton, Stack, TextField, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { useCoreAuditFacetsQuery, useCoreAuditLogsQuery, type AuditRow } from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { DateRangeBar } from '../components/core/DateRangeBar';
import { FilterSelect, SearchBox } from '../components/core/Filters';
import { JsonDiff } from '../components/core/JsonDiff';
import { fmtDateTime } from '../utils/format';

const KEYS = ['q', 'action', 'entityType', 'entityId', 'actorId', 'from', 'to'];

function Meta({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <Box className="flex justify-between gap-3">
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ textAlign: 'right', wordBreak: 'break-all' }}>
        {value || '–'}
      </Typography>
    </Box>
  );
}

/** Read-only audit trail. There is deliberately no edit or delete anywhere in the UI or API. */
export default function AuditLogsPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams({ pageSize: 50 });
  const { data, isLoading, isFetching, error, refetch } = useCoreAuditLogsQuery(lp.query(KEYS));
  const facets = useCoreAuditFacetsQuery();
  const openId = lp.get('log');
  const open = data?.data.find((r) => r.id === openId);

  const columns: Column<AuditRow>[] = [
    { key: 'at', header: t('audit.when'), render: (r) => fmtDateTime(r.createdAt) },
    {
      key: 'actor',
      header: t('audit.actor'),
      render: (r) => (
        <Box>
          <Typography variant="body2">{r.actorName ?? t('audit.system')}</Typography>
          <Typography variant="caption" color="text.secondary">
            {r.actorRole?.replace(/_/g, ' ').toLowerCase() ?? ''}
          </Typography>
        </Box>
      ),
    },
    { key: 'action', header: t('audit.action'), render: (r) => <Typography variant="body2" fontWeight={600} sx={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>{r.action}</Typography> },
    {
      key: 'entity',
      header: t('audit.entity'),
      hideOnMobile: true,
      render: (r) => (
        <Box>
          <Typography variant="body2">{r.entityType}</Typography>
          <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
            {r.entityId}
          </Typography>
        </Box>
      ),
    },
    { key: 'ip', header: t('audit.ip'), hideOnMobile: true, render: (r) => r.ipAddress ?? '–' },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.audit')} subtitle={t('audit.subtitle')} />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isLoading || isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(r) => lp.set({ log: r.id }, { resetPage: false, replace: false })}
        emptyTitle={t('audit.empty')}
        dense
        toolbar={
          <Box className="flex w-full flex-col gap-2">
            <Box className="flex flex-wrap items-center gap-2">
              <SearchBox placeholder={t('audit.search')} />
              <FilterSelect label={t('audit.action')} param="action" options={(facets.data?.actions ?? []).map((a) => ({ value: a, label: a }))} width={220} />
              <FilterSelect label={t('audit.entityType')} param="entityType" options={(facets.data?.entityTypes ?? []).map((a) => ({ value: a, label: a }))} />
              <TextField
                key={lp.get('entityId') ?? ''}
                size="small"
                label={t('audit.entityId')}
                defaultValue={lp.get('entityId') ?? ''}
                onBlur={(e) => lp.set({ entityId: e.target.value.trim() || undefined })}
                onKeyDown={(e) => e.key === 'Enter' && lp.set({ entityId: (e.target as HTMLInputElement).value.trim() || undefined })}
                fullWidth={false}
                sx={{ width: { xs: '100%', sm: 220 } }}
              />
            </Box>
            <DateRangeBar optional />
          </Box>
        }
      />
      <Drawer anchor="right" open={!!open} onClose={() => lp.set({ log: undefined }, { resetPage: false, replace: false })} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 560 } } } }}>
        {open && (
          <Box sx={{ p: 2 }} role="region" aria-label={t('audit.detail')}>
            <Box className="mb-2 flex items-center justify-between gap-2">
              <Typography variant="h5" component="h2" sx={{ fontFamily: 'ui-monospace, monospace' }}>
                {open.action}
              </Typography>
              <IconButton onClick={() => lp.set({ log: undefined }, { resetPage: false, replace: false })} aria-label={t('common.cancel')}>
                <CloseIcon />
              </IconButton>
            </Box>
            <Stack spacing={0.5} sx={{ mb: 2 }}>
              <Meta label={t('audit.when')} value={fmtDateTime(open.createdAt)} />
              <Meta label={t('audit.actor')} value={`${open.actorName ?? t('audit.system')}${open.actorEmail ? ` <${open.actorEmail}>` : ''}`} />
              <Meta label={t('audit.role')} value={open.actorRole} />
              <Meta label={t('audit.entityType')} value={open.entityType} />
              <Meta label={t('audit.entityId')} value={open.entityId} />
              <Meta label={t('audit.ip')} value={open.ipAddress} />
              <Meta label={t('audit.device')} value={open.userAgent} />
            </Stack>
            <JsonDiff before={open.before} after={open.after} />
          </Box>
        )}
      </Drawer>
    </Box>
  );
}
