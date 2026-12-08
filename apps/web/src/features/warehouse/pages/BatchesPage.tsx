import { useEffect, useState } from 'react';
import { Box, Button, Chip, InputAdornment, MenuItem, Tab, Tabs, TextField, Typography } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useWhBatchesQuery, useWhExpireBatchMutation } from '../api';
import type { Batch } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { fmtDate } from '../utils';
import { useDebounced } from './InventoryPage';

type BatchTab = 'expiring' | 'expired' | 'all';

export function BatchesPage() {
  const { t, i18n } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as BatchTab | null) ?? 'expiring';
  const [within, setWithin] = useState(7);
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [target, setTarget] = useState<Batch | null>(null);
  const [expire, { isLoading: expiring }] = useWhExpireBatchMutation();

  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [tab, within, q]);

  const { data, isFetching, error, refetch } = useWhBatchesQuery({
    warehouseId,
    ...page,
    q: q || undefined,
    expiringWithinDays: tab === 'expiring' ? within : undefined,
    expired: tab === 'expired' ? true : undefined,
  });

  const expiryLabel = (b: Batch) => {
    if (!b.expiryDate || b.daysToExpiry === null) return <Typography variant="body2" color="text.secondary">{t('batches.noExpiry')}</Typography>;
    const tone = b.isExpired ? 'error' : b.daysToExpiry <= 7 ? 'warning' : 'default';
    const text = b.isExpired
      ? t('batches.expiredAgo', { count: Math.abs(b.daysToExpiry) })
      : b.daysToExpiry === 0
        ? t('batches.expiresToday')
        : t('batches.expiresIn', { count: b.daysToExpiry });
    return (
      <Box>
        <Typography variant="body2">{fmtDate(b.expiryDate, i18n.language)}</Typography>
        <Chip size="small" variant="outlined" color={tone} label={text} />
      </Box>
    );
  };

  const columns: Column<Batch>[] = [
    { key: 'batch', header: t('batches.columns.batch'), render: (b) => <Typography fontFamily="monospace">{b.batchNumber}</Typography> },
    {
      key: 'product',
      header: t('batches.columns.product'),
      render: (b) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {b.productName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {b.variantLabel} · {b.sku}
          </Typography>
        </Box>
      ),
    },
    { key: 'supplier', header: t('batches.columns.supplier'), render: (b) => b.supplierName ?? '—', hideOnMobile: true },
    { key: 'remaining', header: t('batches.columns.remaining'), align: 'right', render: (b) => `${b.remainingQty} / ${b.quantity}` },
    { key: 'cost', header: t('batches.columns.cost'), align: 'right', render: (b) => formatINR(b.costPaise), hideOnMobile: true },
    { key: 'expiry', header: t('batches.columns.expiry'), render: expiryLabel },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (b) =>
        b.remainingQty > 0 && b.expiryDate ? (
          <Button size="small" color="error" variant={b.isExpired ? 'contained' : 'outlined'} onClick={() => setTarget(b)}>
            {t('batches.markExpired')}
          </Button>
        ) : null,
    },
  ];

  return (
    <Box>
      <PageHeader title={t('batches.title')} subtitle={t('batches.subtitle')} />
      <Tabs
        value={tab}
        onChange={(_, v: BatchTab) => setParams(v === 'expiring' ? {} : { tab: v }, { replace: true })}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mb: 2 }}
      >
        <Tab value="expiring" label={t('batches.tabs.expiring')} />
        <Tab value="expired" label={t('batches.tabs.expired')} />
        <Tab value="all" label={t('batches.tabs.all')} />
      </Tabs>
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(b) => b.id}
        loading={isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        emptyTitle={t('batches.empty')}
        toolbar={
          <>
            {tab === 'expiring' && (
              <TextField select size="small" label={t('batches.within')} value={within} onChange={(e) => setWithin(Number(e.target.value))} sx={{ width: 140 }}>
                {[3, 7, 15, 30, 60].map((d) => (
                  <MenuItem key={d} value={d}>
                    {t('batches.days', { count: d })}
                  </MenuItem>
                ))}
              </TextField>
            )}
            <TextField
              size="small"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('common.search')}
              sx={{ maxWidth: 320 }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
            />
          </>
        }
      />
      <ConfirmationDialog
        open={!!target}
        destructive
        loading={expiring}
        title={t('batches.confirmTitle', { batch: target?.batchNumber ?? '' })}
        body={target ? t('batches.confirmBody', { qty: target.remainingQty, product: `${target.productName} ${target.variantLabel}` }) : undefined}
        confirmLabel={t('batches.markExpired')}
        onClose={() => setTarget(null)}
        onConfirm={() => {
          if (!target) return;
          expire({ warehouseId, batchId: target.id })
            .unwrap()
            .then((r) => {
              toast(t('batches.done', { qty: r.removedQty }), 'success');
              setTarget(null);
            })
            .catch((err: unknown) => toast(errorMessage(err), 'error'));
        }}
      />
    </Box>
  );
}
