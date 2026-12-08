import { useEffect, useState } from 'react';
import { Box, Button, Chip, FormControlLabel, IconButton, InputAdornment, Menu, MenuItem, Switch, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SearchIcon from '@mui/icons-material/Search';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { Money } from '@/shared/components/Money';
import { useWhInventoryQuery } from '../api';
import type { InventoryFilter, InventoryRow } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { AddProductDialog, AdjustDialog, DamageDialog, ListingDialog, listingTargetFromLookup, listingTargetFromRow, type DamageTarget } from '../components/InventoryDialogs';
import { MovementsDrawer } from '../components/MovementsDrawer';

const FILTERS: Array<InventoryFilter | 'all'> = ['all', 'low', 'out', 'unlisted'];

/** Debounced value for search boxes. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function InventoryPage() {
  const { t } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const filter = (params.get('filter') as InventoryFilter | null) ?? undefined;
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [byBin, setByBin] = useState(false);
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const { data, isFetching, error, refetch } = useWhInventoryQuery({ warehouseId, ...page, q: q || undefined, filter, sort: byBin ? 'bin' : 'name' });

  const [menu, setMenu] = useState<{ el: HTMLElement; row: InventoryRow } | null>(null);
  const [listing, setListing] = useState<ReturnType<typeof listingTargetFromRow> | null>(null);
  const [adjustId, setAdjustId] = useState<string | null>(null);
  const [damage, setDamage] = useState<DamageTarget | null>(null);
  const [history, setHistory] = useState<InventoryRow | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [q, filter, byBin]);

  // Always hand the adjust dialog the freshest row so its optimistic-lock version is current.
  const adjustRow = data?.data.find((r) => r.id === adjustId) ?? null;

  const columns: Column<InventoryRow>[] = [
    {
      key: 'product',
      header: t('inventory.columns.product'),
      render: (r) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {r.productName}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {r.variantLabel} · {r.sku}
          </Typography>
          <Box className="mt-0.5 flex gap-1">
            {r.isLow && <Chip size="small" color="warning" variant="outlined" label={t('inventory.low')} />}
            {!r.isListed && <Chip size="small" variant="outlined" label={t('inventory.unlisted')} />}
          </Box>
        </Box>
      ),
    },
    { key: 'bin', header: t('inventory.columns.bin'), render: (r) => <Typography fontFamily="monospace">{r.binLocation || '—'}</Typography> },
    { key: 'price', header: t('inventory.columns.price'), align: 'right', render: (r) => <Money paise={r.pricePaise} mrpPaise={r.mrpPaise} variant="body2" />, hideOnMobile: true },
    {
      key: 'available',
      header: t('inventory.columns.available'),
      align: 'right',
      render: (r) => (
        <Typography fontWeight={700} color={r.availableQty === 0 ? 'error.main' : r.isLow ? 'warning.main' : 'text.primary'}>
          {r.availableQty}
        </Typography>
      ),
    },
    { key: 'reserved', header: t('inventory.columns.reserved'), align: 'right', render: (r) => r.reservedQty },
    { key: 'damaged', header: t('inventory.columns.damaged'), align: 'right', render: (r) => r.damagedQty ?? 0, hideOnMobile: true },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <Box className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="small" variant="outlined" onClick={() => setAdjustId(r.id)}>
            {t('inventory.adjust')}
          </Button>
          <IconButton size="small" aria-label={t('common.actions')} onClick={(e) => setMenu({ el: e.currentTarget, row: r })}>
            <MoreVertIcon fontSize="small" />
          </IconButton>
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
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>
            {t('inventory.addProduct')}
          </Button>
        }
      />
      <Box className="mb-3 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <Chip
            key={f}
            label={t(`inventory.filters.${f}`)}
            color={(filter ?? 'all') === f ? 'primary' : 'default'}
            variant={(filter ?? 'all') === f ? 'filled' : 'outlined'}
            onClick={() => {
              const next = new URLSearchParams(params);
              if (f === 'all') next.delete('filter');
              else next.set('filter', f);
              setParams(next, { replace: true });
            }}
          />
        ))}
        <FormControlLabel control={<Switch checked={byBin} onChange={(_, v) => setByBin(v)} />} label={t('inventory.sortBin')} sx={{ ml: 'auto' }} />
      </Box>
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        onRowClick={(r) => setListing(listingTargetFromRow(r))}
        emptyTitle={t('inventory.empty')}
        emptyBody={t('inventory.emptyBody')}
        toolbar={
          <TextField
            size="small"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.search')}
            sx={{ maxWidth: 360 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
        }
      />

      <Menu anchorEl={menu?.el} open={!!menu} onClose={() => setMenu(null)}>
        <MenuItem
          onClick={() => {
            if (menu) setListing(listingTargetFromRow(menu.row));
            setMenu(null);
          }}
        >
          {t('inventory.edit')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) setDamage({ variantId: menu.row.variantId, productName: menu.row.productName, variantLabel: menu.row.variantLabel, availableQty: menu.row.availableQty });
            setMenu(null);
          }}
        >
          {t('inventory.damage')}
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (menu) setHistory(menu.row);
            setMenu(null);
          }}
        >
          {t('inventory.history')}
        </MenuItem>
      </Menu>

      <ListingDialog target={listing} onClose={() => setListing(null)} />
      <AdjustDialog row={adjustRow} onClose={() => setAdjustId(null)} />
      <DamageDialog open={!!damage} target={damage} onClose={() => setDamage(null)} />
      <MovementsDrawer open={!!history} onClose={() => setHistory(null)} variantId={history?.variantId} title={history ? `${history.productName} · ${history.variantLabel}` : undefined} />
      <AddProductDialog
        open={adding}
        onClose={() => setAdding(false)}
        onFound={(r) => {
          setAdding(false);
          setListing(listingTargetFromLookup(r));
        }}
      />
    </Box>
  );
}
