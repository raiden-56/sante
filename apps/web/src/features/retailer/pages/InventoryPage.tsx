import { useEffect, useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { Box, Button, Chip, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import HistoryIcon from '@mui/icons-material/History';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { Money } from '@/shared/components/Money';
import { useToast } from '@/shared/components/Toast';
import { useRetailerInventoryQuery } from '../api';
import { AdjustDialog } from '../components/AdjustDialog';
import { CsvImportDialog } from '../components/CsvImportDialog';
import { ListingDialog } from '../components/ListingDialog';
import { MovementsDrawer } from '../components/MovementsDrawer';
import { downloadFromApi } from '../download';
import { useCurrentShop } from '../hooks/useCurrentShop';
import type { InventoryRowDTO } from '../types';

type Filter = 'all' | 'low' | 'out' | 'unlisted';
const FILTERS: Filter[] = ['all', 'low', 'out', 'unlisted'];

export function InventoryPage() {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const { shopId } = useCurrentShop();
  const [params, setParams] = useSearchParams();
  const filter = (FILTERS.includes(params.get('filter') as Filter) ? params.get('filter') : 'all') as Filter;
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [adjustRow, setAdjustRow] = useState<InventoryRowDTO | null>(null);
  const [editRow, setEditRow] = useState<InventoryRowDTO | null>(null);
  const [history, setHistory] = useState<{ variantId?: string; title?: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [filter, debounced, shopId]);

  const list = useRetailerInventoryQuery({ shopId, q: debounced || undefined, filter: filter === 'all' ? undefined : filter, page: page.page, pageSize: page.pageSize });

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadFromApi(`/retailer/shops/${shopId}/inventory/export.csv`, 'inventory.csv');
    } catch (e) {
      toast(e instanceof Error ? e.message : t('inventory.exportFailed'), 'error');
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<InventoryRowDTO>[] = [
    {
      key: 'product',
      header: t('inventory.product'),
      render: (r) => (
        <Box sx={{ minWidth: 0, textAlign: 'left' }}>
          <Typography variant="body2" fontWeight={600} sx={{ wordBreak: 'break-word' }}>
            {r.productName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {r.variantLabel} · {r.sku}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'price',
      header: t('inventory.price'),
      render: (r) => (
        <Box>
          <Money paise={r.pricePaise} mrpPaise={r.mrpPaise} variant="body2" />
          {r.discountBps > 0 && (
            <Typography variant="caption" color="secondary.main" component="div">
              {t('inventory.discountOff', { pct: r.discountBps / 100 })}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      key: 'stock',
      header: t('inventory.stock'),
      align: 'right',
      render: (r) => (
        <Box>
          <Typography variant="body2" fontWeight={700} color={r.availableQty === 0 ? 'error.main' : r.isLow ? 'warning.main' : 'text.primary'}>
            {r.availableQty}
          </Typography>
          {r.reservedQty > 0 && (
            <Typography variant="caption" color="text.secondary">
              {t('inventory.reservedN', { count: r.reservedQty })}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      key: 'status',
      header: t('inventory.status'),
      render: (r) => (
        <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap justifyContent={{ xs: 'flex-end', sm: 'flex-start' }}>
          {!r.isListed && <Chip size="small" label={t('inventory.unlisted')} />}
          {r.availableQty === 0 ? (
            <Chip size="small" color="error" variant="outlined" label={t('inventory.out')} />
          ) : r.isLow ? (
            <Chip size="small" color="warning" variant="outlined" label={t('inventory.low')} />
          ) : null}
          {r.ownProduct && <Chip size="small" variant="outlined" color="primary" label={t('inventory.own')} />}
        </Stack>
      ),
    },
    {
      key: 'actions',
      header: t('inventory.actions'),
      align: 'right',
      render: (r) => (
        <Box className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Tooltip title={t('inventory.adjust')}>
            <IconButton aria-label={t('inventory.adjust')} onClick={() => setAdjustRow(r)}>
              <TuneIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('inventory.editListing')}>
            <IconButton aria-label={t('inventory.editListing')} onClick={() => setEditRow(r)}>
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('inventory.history')}>
            <IconButton aria-label={t('inventory.history')} onClick={() => setHistory({ variantId: r.variantId, title: `${r.productName} · ${r.variantLabel}` })}>
              <HistoryIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader
        title={t('inventory.title')}
        subtitle={t('inventory.subtitle')}
        actions={
          <>
            <Button startIcon={<FileDownloadOutlinedIcon />} onClick={() => void exportCsv()} disabled={exporting}>
              {t('inventory.export')}
            </Button>
            <Button startIcon={<FileUploadOutlinedIcon />} onClick={() => setImportOpen(true)}>
              {t('inventory.import')}
            </Button>
            <Button startIcon={<HistoryIcon />} onClick={() => setHistory({})}>
              {t('inventory.allMovements')}
            </Button>
            <Button component={RouterLink} to="/retailer/inventory/count" variant="outlined" startIcon={<FactCheckOutlinedIcon />}>
              {t('inventory.count')}
            </Button>
          </>
        }
      />
      <Stack direction="row" spacing={1} sx={{ mb: 2 }} flexWrap="wrap" useFlexGap>
        {FILTERS.map((f) => (
          <Chip
            key={f}
            label={t(`inventory.filters.${f}`)}
            color={filter === f ? 'primary' : 'default'}
            variant={filter === f ? 'filled' : 'outlined'}
            onClick={() => {
              const next = new URLSearchParams(params);
              if (f === 'all') next.delete('filter');
              else next.set('filter', f);
              setParams(next, { replace: true });
            }}
          />
        ))}
      </Stack>
      <DataTable
        columns={columns}
        rows={list.data?.data}
        rowKey={(r) => r.id}
        loading={list.isFetching}
        error={list.error}
        onRetry={() => void list.refetch()}
        meta={list.data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        emptyTitle={debounced || filter !== 'all' ? t('inventory.noMatch') : t('inventory.empty')}
        emptyBody={debounced || filter !== 'all' ? undefined : t('inventory.emptyBody')}
        toolbar={<TextField size="small" placeholder={t('inventory.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: 280 }} slotProps={{ htmlInput: { 'aria-label': t('inventory.search') } }} />}
      />
      <AdjustDialog shopId={shopId} row={adjustRow} onClose={() => setAdjustRow(null)} />
      <ListingDialog shopId={shopId} mode="edit" target={editRow} onClose={() => setEditRow(null)} />
      <MovementsDrawer shopId={shopId} open={!!history} variantId={history?.variantId} title={history?.title} onClose={() => setHistory(null)} />
      <CsvImportDialog shopId={shopId} open={importOpen} onClose={() => setImportOpen(false)} />
    </Box>
  );
}
