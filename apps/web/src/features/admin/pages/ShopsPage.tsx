import { Box, Chip, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { APPROVAL_STATUSES, SHOP_CATEGORIES } from '@santhe/shared';
import { PageHeader } from '@/shared/components/Feedback';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { StatusChip } from '@/shared/components/StatusChip';
import { useOpsShopsQuery, type ShopRow } from '../api/opsApi';
import { useListParams } from '../hooks/useListParams';
import { fmtBps, fmtDate } from '../utils/format';
import { SearchBox, SelectFilter } from '../components/ops/ui';

export default function ShopsPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const lp = useListParams();
  const { data, isFetching, error, refetch } = useOpsShopsQuery(lp.query(['q', 'status', 'category']));

  const columns: Column<ShopRow>[] = [
    {
      key: 'name',
      header: t('shops.name'),
      render: (r) => (
        <Box>
          <strong>{r.name}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {r.code} · {r.pincode}
          </Typography>
        </Box>
      ),
    },
    { key: 'owner', header: t('shops.owner'), render: (r) => r.ownerName, hideOnMobile: true },
    { key: 'category', header: t('shops.category'), render: (r) => t(`shops.categories.${r.category}`), hideOnMobile: true },
    { key: 'zone', header: t('shops.zone'), render: (r) => r.zoneName ?? '–', hideOnMobile: true },
    { key: 'commission', header: t('shops.commission'), render: (r) => (r.commissionBps == null ? t('shops.categoryRates') : fmtBps(r.commissionBps)), hideOnMobile: true },
    {
      key: 'status',
      header: t('common.status'),
      render: (r) => (
        <Box className="flex flex-wrap justify-end gap-1 sm:justify-start">
          <StatusChip status={r.status} />
          {r.status === 'APPROVED' && <Chip size="small" variant="outlined" color={r.isOpen ? 'success' : 'default'} label={r.isOpen ? t('shops.open') : t('shops.closed')} />}
        </Box>
      ),
    },
    { key: 'createdAt', header: t('common.created'), render: (r) => fmtDate(r.createdAt), hideOnMobile: true },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.shops')} subtitle={t('shops.subtitle')} />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(r) => navigate(`/admin/shops/${r.id}`)}
        emptyTitle={t('shops.empty')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} placeholder={t('shops.searchHint')} />
            <SelectFilter label={t('common.status')} value={lp.get('status')} onChange={(status) => lp.set({ status })} options={APPROVAL_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`, { ns: 'common' }) }))} />
            <SelectFilter label={t('shops.category')} value={lp.get('category')} onChange={(category) => lp.set({ category })} options={SHOP_CATEGORIES.map((c) => ({ value: c, label: t(`shops.categories.${c}`) }))} />
          </>
        }
      />
    </Box>
  );
}
