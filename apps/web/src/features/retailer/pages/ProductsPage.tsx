import { useEffect, useState } from 'react';
import { Avatar, Box, Button, Chip, IconButton, Stack, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import TravelExploreIcon from '@mui/icons-material/TravelExplore';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { Money } from '@/shared/components/Money';
import { useToast } from '@/shared/components/Toast';
import { useRetailerDeleteProductMutation, useRetailerInventoryQuery, useRetailerProductsQuery } from '../api';
import { CatalogAddDialog } from '../components/CatalogAddDialog';
import { ListingDialog } from '../components/ListingDialog';
import { ProductFormDialog } from '../components/ProductFormDialog';
import { useCurrentShop } from '../hooks/useCurrentShop';
import type { InventoryRowDTO, OwnProductDTO } from '../types';

export function ProductsPage() {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const { shopId } = useCurrentShop();
  const [tab, setTab] = useState<'listed' | 'own'>('listed');
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [form, setForm] = useState<{ product: OwnProductDTO | null } | null>(null);
  const [toDelete, setToDelete] = useState<OwnProductDTO | null>(null);
  const [editListing, setEditListing] = useState<InventoryRowDTO | null>(null);
  const [remove, removeState] = useRetailerDeleteProductMutation();

  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [tab, debounced, shopId]);

  const own = useRetailerProductsQuery({ shopId, q: debounced || undefined, ...page }, { skip: tab !== 'own' });
  const listed = useRetailerInventoryQuery({ shopId, q: debounced || undefined, filter: 'listed', ...page }, { skip: tab !== 'listed' });

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await remove({ shopId, productId: toDelete.id }).unwrap();
      toast(t('products.deleted'), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    } finally {
      setToDelete(null);
    }
  };

  const ownColumns: Column<OwnProductDTO>[] = [
    {
      key: 'name',
      header: t('products.name'),
      render: (p) => (
        <Box className="flex items-center gap-2" sx={{ minWidth: 0 }}>
          <Avatar variant="rounded" src={p.images[0]} alt="" sx={{ width: 40, height: 40, display: { xs: 'none', sm: 'flex' } }}>
            {p.name.slice(0, 1)}
          </Avatar>
          <Box sx={{ minWidth: 0, textAlign: 'left' }}>
            <Typography variant="body2" fontWeight={600} sx={{ wordBreak: 'break-word' }}>
              {p.name}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {p.categoryName}
            </Typography>
          </Box>
        </Box>
      ),
    },
    {
      key: 'variants',
      header: t('products.variantsCol'),
      render: (p) => (
        <Stack spacing={0.25} alignItems={{ xs: 'flex-end', sm: 'flex-start' }}>
          {p.variants.map((v) => (
            <Typography key={v.id} variant="caption">
              {v.label} · {formatINR(v.listing?.pricePaise ?? v.basePricePaise)} · {t('inventory.availableN', { count: v.listing?.availableQty ?? 0 })}
            </Typography>
          ))}
        </Stack>
      ),
    },
    { key: 'status', header: t('products.status'), render: (p) => <Chip size="small" variant="outlined" label={t(`products.statuses.${p.status}`, { defaultValue: p.status })} />, hideOnMobile: true },
    {
      key: 'actions',
      header: t('inventory.actions'),
      align: 'right',
      render: (p) => (
        <Box className="flex justify-end gap-0.5" onClick={(e) => e.stopPropagation()}>
          <Tooltip title={t('products.edit')}>
            <IconButton aria-label={t('products.edit')} onClick={() => setForm({ product: p })}>
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('products.delete')}>
            <IconButton aria-label={t('products.delete')} onClick={() => setToDelete(p)}>
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ),
    },
  ];

  const listedColumns: Column<InventoryRowDTO>[] = [
    {
      key: 'name',
      header: t('products.name'),
      render: (r) => (
        <Box className="flex items-center gap-2" sx={{ minWidth: 0 }}>
          <Avatar variant="rounded" src={r.imageUrl ?? undefined} alt="" sx={{ width: 40, height: 40, display: { xs: 'none', sm: 'flex' } }}>
            {r.productName.slice(0, 1)}
          </Avatar>
          <Box sx={{ minWidth: 0, textAlign: 'left' }}>
            <Typography variant="body2" fontWeight={600} sx={{ wordBreak: 'break-word' }}>
              {r.productName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {r.variantLabel} · {r.sku}
            </Typography>
          </Box>
        </Box>
      ),
    },
    { key: 'price', header: t('inventory.price'), render: (r) => <Money paise={r.pricePaise} mrpPaise={r.mrpPaise} variant="body2" /> },
    { key: 'stock', header: t('inventory.stock'), align: 'right', render: (r) => r.availableQty },
    { key: 'source', header: t('products.source'), render: (r) => <Chip size="small" variant="outlined" color={r.ownProduct ? 'primary' : 'default'} label={r.ownProduct ? t('inventory.own') : t('products.catalogue')} />, hideOnMobile: true },
    {
      key: 'actions',
      header: t('inventory.actions'),
      align: 'right',
      render: (r) => (
        <Button size="small" onClick={(e) => { e.stopPropagation(); setEditListing(r); }}>
          {t('products.editListing')}
        </Button>
      ),
    },
  ];

  const search = <TextField size="small" placeholder={t('products.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ maxWidth: 280 }} slotProps={{ htmlInput: { 'aria-label': t('products.search') } }} />;

  return (
    <Box>
      <PageHeader
        title={t('products.title')}
        subtitle={t('products.subtitle')}
        actions={
          <>
            <Button variant="outlined" startIcon={<TravelExploreIcon />} onClick={() => setCatalogOpen(true)}>
              {t('products.addCatalogue')}
            </Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setForm({ product: null })}>
              {t('products.createOwn')}
            </Button>
          </>
        }
      />
      <Tabs value={tab} onChange={(_, v: 'listed' | 'own') => setTab(v)} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="listed" label={t('products.tabs.listed')} />
        <Tab value="own" label={t('products.tabs.own')} />
      </Tabs>
      {tab === 'listed' ? (
        <DataTable
          columns={listedColumns}
          rows={listed.data?.data}
          rowKey={(r) => r.id}
          loading={listed.isFetching}
          error={listed.error}
          onRetry={() => void listed.refetch()}
          meta={listed.data?.meta}
          onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
          emptyTitle={t('products.listedEmpty')}
          emptyBody={t('products.listedEmptyBody')}
          toolbar={search}
        />
      ) : (
        <DataTable
          columns={ownColumns}
          rows={own.data?.data}
          rowKey={(p) => p.id}
          loading={own.isFetching}
          error={own.error}
          onRetry={() => void own.refetch()}
          meta={own.data?.meta}
          onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
          onRowClick={(p) => setForm({ product: p })}
          emptyTitle={t('products.empty')}
          emptyBody={t('products.emptyBody')}
          toolbar={search}
        />
      )}
      <CatalogAddDialog shopId={shopId} open={catalogOpen} onClose={() => setCatalogOpen(false)} />
      <ProductFormDialog shopId={shopId} open={!!form} product={form?.product ?? null} onClose={() => setForm(null)} />
      <ListingDialog shopId={shopId} mode="edit" target={editListing} onClose={() => setEditListing(null)} />
      <ConfirmationDialog
        open={!!toDelete}
        title={t('products.deleteTitle')}
        body={t('products.deleteBody', { name: toDelete?.name ?? '' })}
        destructive
        confirmLabel={t('products.delete')}
        loading={removeState.isLoading}
        onClose={() => setToDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </Box>
  );
}
