import { Box, Chip, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { APPROVAL_STATUSES } from '@santhe/shared';
import { PageHeader } from '@/shared/components/Feedback';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { StatusChip } from '@/shared/components/StatusChip';
import { useOpsRidersQuery, type RiderRow } from '../api/opsApi';
import { useListParams } from '../hooks/useListParams';
import { fmtDateTime, formatINR } from '../utils/format';
import { SearchBox, SelectFilter } from '../components/ops/ui';

export default function RidersPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const lp = useListParams();
  const { data, isFetching, error, refetch } = useOpsRidersQuery(lp.query(['q', 'status', 'online']));

  const columns: Column<RiderRow>[] = [
    {
      key: 'name',
      header: t('riders.name'),
      render: (r) => (
        <Box>
          <strong>{r.fullName}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {r.phone ?? '–'}
          </Typography>
        </Box>
      ),
    },
    { key: 'vehicle', header: t('riders.vehicle'), render: (r) => `${t(`riders.vehicleTypes.${r.vehicleType}`)} · ${r.vehicleNumber}`, hideOnMobile: true },
    { key: 'zone', header: t('riders.homeZone'), render: (r) => r.homeZoneName ?? '–', hideOnMobile: true },
    {
      key: 'online',
      header: t('riders.online'),
      render: (r) => (
        <Box className="flex flex-wrap justify-end gap-1 sm:justify-start">
          <Chip size="small" variant="outlined" color={r.isOnline ? 'success' : 'default'} label={r.isOnline ? t('riders.onlineNow') : t('riders.offline')} />
          {r.activeAssignments > 0 && <Chip size="small" color="primary" variant="outlined" label={t('riders.busy')} />}
        </Box>
      ),
    },
    { key: 'deliveries', header: t('riders.deliveries'), render: (r) => r.deliveries, align: 'right', hideOnMobile: true },
    { key: 'rating', header: t('riders.rating'), render: (r) => (r.rating ? r.rating.toFixed(1) : '–'), align: 'right', hideOnMobile: true },
    { key: 'cash', header: t('riders.cashInHand'), render: (r) => <Typography component="span" color={r.cashInHandPaise > 0 ? 'warning.main' : undefined} fontWeight={600}>{formatINR(r.cashInHandPaise)}</Typography>, align: 'right' },
    { key: 'status', header: t('common.status'), render: (r) => <StatusChip status={r.status} /> },
    { key: 'seen', header: t('riders.lastSeen'), render: (r) => fmtDateTime(r.lastSeenAt), hideOnMobile: true },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.riders')} subtitle={t('riders.subtitle')} />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.userId}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(r) => navigate(`/admin/riders/${r.userId}`)}
        emptyTitle={t('riders.empty')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} placeholder={t('riders.searchHint')} />
            <SelectFilter label={t('common.status')} value={lp.get('status')} onChange={(status) => lp.set({ status })} options={APPROVAL_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`, { ns: 'common' }) }))} />
            <SelectFilter
              label={t('riders.online')}
              value={lp.get('online')}
              onChange={(online) => lp.set({ online })}
              options={[
                { value: 'true', label: t('riders.onlineNow') },
                { value: 'false', label: t('riders.offline') },
              ]}
            />
          </>
        }
      />
    </Box>
  );
}
