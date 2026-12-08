import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '@/shared/components/Feedback';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { useOpsWarehousesQuery, type WarehouseRow } from '../api/opsApi';
import { useListParams } from '../hooks/useListParams';
import { ActiveChip, SearchBox, SelectFilter } from '../components/ops/ui';
import { WarehouseFormDialog } from '../components/ops/WarehouseFormDialog';

export default function WarehousesPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const lp = useListParams();
  const [creating, setCreating] = useState(false);
  const { data, isFetching, error, refetch } = useOpsWarehousesQuery(lp.query(['q', 'active']));

  const columns: Column<WarehouseRow>[] = [
    {
      key: 'name',
      header: t('warehouses.name'),
      render: (r) => (
        <Box>
          <strong>{r.name}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {r.code} · {r.pincode}
          </Typography>
        </Box>
      ),
    },
    { key: 'zone', header: t('warehouses.zone'), render: (r) => r.zoneName ?? '–', hideOnMobile: true },
    { key: 'hours', header: t('warehouses.hours'), render: (r) => `${r.openingTime}–${r.closingTime}`, hideOnMobile: true },
    { key: 'staff', header: t('warehouses.staff'), render: (r) => r.staffCount, align: 'right' },
    { key: 'skus', header: t('warehouses.skus'), render: (r) => r.skuCount, align: 'right', hideOnMobile: true },
    { key: 'active', header: t('warehouses.activeOrders'), render: (r) => r.activeOrders, align: 'right' },
    { key: 'status', header: t('common.status'), render: (r) => <ActiveChip active={r.isActive} /> },
  ];

  return (
    <Box>
      <PageHeader
        title={t('nav.warehouses')}
        subtitle={t('warehouses.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
            {t('warehouses.add')}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(r) => navigate(`/admin/warehouses/${r.id}`)}
        emptyTitle={t('warehouses.empty')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />
            <SelectFilter
              label={t('common.status')}
              value={lp.get('active')}
              onChange={(active) => lp.set({ active })}
              options={[
                { value: 'true', label: t('common.active') },
                { value: 'false', label: t('common.inactive') },
              ]}
            />
          </>
        }
      />
      <WarehouseFormDialog open={creating} onClose={() => setCreating(false)} />
    </Box>
  );
}
