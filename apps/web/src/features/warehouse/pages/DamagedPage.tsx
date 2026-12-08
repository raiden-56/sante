import { useState } from 'react';
import { Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { EmptyState, PageHeader } from '@/shared/components/Feedback';
import { useWhDamagedQuery } from '../api';
import type { Movement } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { DamageDialog } from '../components/InventoryDialogs';
import { fmtDate } from '../utils';

export function DamagedPage() {
  const { t, i18n } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [recording, setRecording] = useState(false);
  const { data, isFetching, error, refetch } = useWhDamagedQuery({ warehouseId, ...page });

  const columns: Column<Movement>[] = [
    { key: 'date', header: t('common.date'), render: (m) => fmtDate(m.createdAt, i18n.language, true) },
    {
      key: 'product',
      header: t('common.product'),
      render: (m) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {m.productName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {m.variantLabel} · {m.sku}
          </Typography>
        </Box>
      ),
    },
    { key: 'qty', header: t('common.qty'), align: 'right', render: (m) => <Typography color="error.main" fontWeight={700}>{Math.abs(m.quantity)}</Typography> },
    { key: 'reason', header: t('common.reason'), render: (m) => m.reason ?? '—' },
    { key: 'by', header: t('common.by'), render: (m) => m.actorName ?? '—', hideOnMobile: true },
  ];

  return (
    <Box>
      <PageHeader
        title={t('damaged.title')}
        subtitle={t('damaged.subtitle')}
        actions={
          <Button variant="contained" color="error" startIcon={<AddIcon />} onClick={() => setRecording(true)}>
            {t('damaged.record')}
          </Button>
        }
      />
      <Box className="grid gap-3 lg:grid-cols-3">
        <Card>
          <CardContent>
            <Typography variant="h4" sx={{ mb: 1 }}>
              {t('damaged.byItem')}
            </Typography>
            {!data?.byItem.length ? (
              <EmptyState title={t('damaged.empty')} />
            ) : (
              <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
                {data.byItem.map((i) => (
                  <Box key={i.variantId} className="flex items-center justify-between gap-2 py-1.5">
                    <Box>
                      <Typography variant="body2" fontWeight={600}>
                        {i.productName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {i.variantLabel} · {i.binLocation ?? '—'}
                      </Typography>
                    </Box>
                    <Typography fontWeight={700} color="error.main">
                      {i.damagedQty}
                    </Typography>
                  </Box>
                ))}
              </Stack>
            )}
          </CardContent>
        </Card>
        <Box className="lg:col-span-2">
          <Typography variant="h4" sx={{ mb: 1 }}>
            {t('damaged.log')}
          </Typography>
          <DataTable
            columns={columns}
            rows={data?.data}
            rowKey={(m) => m.id}
            loading={isFetching}
            error={error}
            onRetry={() => void refetch()}
            meta={data?.meta}
            onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
            emptyTitle={t('damaged.empty')}
          />
        </Box>
      </Box>
      <DamageDialog open={recording} target={null} onClose={() => setRecording(false)} />
    </Box>
  );
}
