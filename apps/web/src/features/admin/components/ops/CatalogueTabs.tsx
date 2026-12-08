import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import { useTranslation } from 'react-i18next';
import { brandSchema, categorySchema } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { StatusChip } from '@/shared/components/StatusChip';
import { ImageUploader } from '@/shared/components/ImageUploader';
import {
  useOpsBrandsQuery,
  useOpsCategoriesQuery,
  useOpsDeleteBrandMutation,
  useOpsDeleteCategoryMutation,
  useOpsProductStatusMutation,
  useOpsProductsQuery,
  useOpsSaveBrandMutation,
  useOpsSaveCategoryMutation,
  type BrandRow,
  type CategoryRow,
  type ProductRow,
  type ProductStatus,
} from '../../api/opsApi';
import type { useListParams } from '../../hooks/useListParams';
import { fmtBps, fmtDate } from '../../utils/format';
import { ActiveChip, SearchBox, SelectFilter, useRun } from './ui';
import { bpsToPct, pctToBps, slugFrom } from './opsUtils';

type ListParams = ReturnType<typeof useListParams>;

// ── Products ──

const PRODUCT_STATUSES: ProductStatus[] = ['ACTIVE', 'INACTIVE', 'PENDING_APPROVAL'];

function ProductStatusMenu({ row }: { row: ProductRow }) {
  const { t } = useTranslation('admin');
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [target, setTarget] = useState<ProductStatus | null>(null);
  const [setStatus, { isLoading }] = useOpsProductStatusMutation();
  const run = useRun();
  const change = (status: ProductStatus, reason?: string) =>
    void run(() => setStatus({ id: row.id, status, reason }).unwrap(), t('catalogue.statusChanged')).then((ok) => ok && setTarget(null));
  return (
    <>
      <IconButton
        size="small"
        aria-label={t('catalogue.changeStatus')}
        onClick={(e) => {
          e.stopPropagation();
          setAnchor(e.currentTarget);
        }}
      >
        <MoreVertIcon fontSize="small" />
      </IconButton>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} onClick={(e) => e.stopPropagation()}>
        {PRODUCT_STATUSES.filter((s) => s !== row.status).map((s) => (
          <MenuItem
            key={s}
            onClick={() => {
              setAnchor(null);
              if (s === 'ACTIVE') change(s);
              else setTarget(s);
            }}
          >
            {t(`catalogue.setStatus.${s}`)}
          </MenuItem>
        ))}
      </Menu>
      <ConfirmationDialog
        open={!!target}
        title={t('catalogue.statusTitle', { name: row.name })}
        body={target === 'INACTIVE' ? t('catalogue.deactivateBody') : t('catalogue.pendingBody')}
        confirmLabel={target ? t(`catalogue.setStatus.${target}`) : ''}
        destructive={target === 'INACTIVE'}
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={isLoading}
        onConfirm={(reason) => target && change(target, reason)}
        onClose={() => setTarget(null)}
      />
    </>
  );
}

export function ProductsTab({ lp }: { lp: ListParams }) {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const { data: categories } = useOpsCategoriesQuery();
  const { data, isFetching, error, refetch } = useOpsProductsQuery(lp.query(['q', 'status', 'categoryId']));
  const columns: Column<ProductRow>[] = [
    {
      key: 'name',
      header: t('catalogue.product'),
      render: (r) => (
        <Box className="flex items-center gap-2">
          {r.imageUrl ? (
            <Box component="img" src={r.imageUrl} alt="" loading="lazy" sx={{ width: 40, height: 40, borderRadius: 1, objectFit: 'cover', display: { xs: 'none', sm: 'block' } }} />
          ) : null}
          <Box>
            <strong>{r.name}</strong>
            {r.nameKn && (
              <Typography variant="caption" display="block" color="text.secondary">
                {r.nameKn}
              </Typography>
            )}
          </Box>
        </Box>
      ),
    },
    { key: 'category', header: t('catalogue.category'), render: (r) => r.categoryName },
    { key: 'brand', header: t('catalogue.brand'), render: (r) => r.brandName ?? '–', hideOnMobile: true },
    { key: 'variants', header: t('catalogue.variants'), render: (r) => r.variantCount, align: 'right', hideOnMobile: true },
    { key: 'shop', header: t('catalogue.createdBy'), render: (r) => r.createdByShopName ?? 'SANTHE', hideOnMobile: true },
    { key: 'status', header: t('common.status'), render: (r) => <StatusChip status={r.status === 'PENDING_APPROVAL' ? 'PENDING' : r.status} /> },
    { key: 'updated', header: t('common.updated'), render: (r) => fmtDate(r.updatedAt), hideOnMobile: true },
    { key: 'actions', header: '', align: 'right', render: (r) => <ProductStatusMenu row={r} /> },
  ];
  return (
    <DataTable
      columns={columns}
      rows={data?.data}
      rowKey={(r) => r.id}
      loading={isFetching}
      error={error}
      onRetry={refetch}
      meta={data?.meta}
      onPageChange={lp.setPage}
      onRowClick={(r) => navigate(`/admin/catalogue/products/${r.id}`)}
      emptyTitle={t('catalogue.noProducts')}
      toolbar={
        <>
          <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} placeholder={t('catalogue.searchProducts')} />
          <SelectFilter label={t('common.status')} value={lp.get('status')} onChange={(status) => lp.set({ status })} options={PRODUCT_STATUSES.map((s) => ({ value: s, label: t(`catalogue.statuses.${s}`) }))} />
          <SelectFilter
            label={t('catalogue.category')}
            value={lp.get('categoryId')}
            onChange={(categoryId) => lp.set({ categoryId })}
            options={(categories ?? []).map((c) => ({ value: c.id, label: c.parentName ? `${c.parentName} › ${c.name}` : c.name }))}
            width={220}
          />
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => navigate('/admin/catalogue/products/new')}>
            {t('catalogue.addProduct')}
          </Button>
        </>
      }
    />
  );
}

// ── Categories ──

interface CategoryForm {
  name: string;
  nameKn: string;
  slug: string;
  parentId: string;
  sortOrder: number;
  commissionPct: string;
  taxPct: string;
  isActive: boolean;
  imageUrl: string[];
}

function CategoryDialog({ open, onClose, initial, all }: { open: boolean; onClose: () => void; initial: CategoryRow | null; all: CategoryRow[] }) {
  const { t } = useTranslation('admin');
  const [save, { isLoading }] = useOpsSaveCategoryMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, setValue, setError, watch, formState } = useForm<CategoryForm>();
  const err = formState.errors;
  useEffect(() => {
    if (!open) return;
    reset({
      name: initial?.name ?? '',
      nameKn: initial?.nameKn ?? '',
      slug: initial?.slug ?? '',
      parentId: initial?.parentId ?? '',
      sortOrder: initial?.sortOrder ?? 0,
      commissionPct: bpsToPct(initial?.commissionBps ?? 1000),
      taxPct: bpsToPct(initial?.taxBps ?? 0),
      isActive: initial?.isActive ?? true,
      imageUrl: initial?.imageUrl ? [initial.imageUrl] : [],
    });
  }, [open, initial, reset]);
  const slugTouched = !!formState.dirtyFields.slug;
  const name = watch('name');
  useEffect(() => {
    if (open && !initial && !slugTouched && name !== undefined) setValue('slug', slugFrom(name));
  }, [name, open, initial, slugTouched, setValue]);

  const submit = handleSubmit(async (f) => {
    const body = {
      name: f.name,
      nameKn: f.nameKn || null,
      slug: f.slug,
      parentId: f.parentId || null,
      sortOrder: Number(f.sortOrder) || 0,
      commissionBps: pctToBps(f.commissionPct) ?? -1,
      taxBps: pctToBps(f.taxPct) ?? -1,
      isActive: f.isActive,
    };
    const parsed = categorySchema.safeParse(body);
    if (!parsed.success) {
      const fe = parsed.error.flatten().fieldErrors;
      const map: Record<string, keyof CategoryForm> = { commissionBps: 'commissionPct', taxBps: 'taxPct' };
      for (const [k, msgs] of Object.entries(fe)) setError(map[k] ?? (k as keyof CategoryForm), { message: msgs?.[0] ?? t('ops.invalid') });
      return;
    }
    const ok = await run(() => save({ id: initial?.id, body: { ...parsed.data, imageUrl: f.imageUrl[0] ?? null } }).unwrap(), t('common.saved'));
    if (ok) onClose();
  });

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial ? t('catalogue.editCategory') : t('catalogue.addCategory')}</DialogTitle>
      <DialogContent>
        <form id="category-form" onSubmit={submit} noValidate className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label={t('catalogue.name')} {...register('name', { required: t('ops.required') })} error={!!err.name} helperText={err.name?.message} />
          <TextField label={t('catalogue.nameKn')} {...register('nameKn')} />
          <TextField label={t('catalogue.slug')} {...register('slug')} error={!!err.slug} helperText={err.slug?.message ?? t('catalogue.slugHint')} />
          <Controller
            control={control}
            name="parentId"
            render={({ field }) => (
              <TextField select label={t('catalogue.parent')} {...field} value={field.value ?? ''}>
                <MenuItem value="">{t('catalogue.topLevel')}</MenuItem>
                {all
                  .filter((c) => !c.parentId && c.id !== initial?.id)
                  .map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.name}
                    </MenuItem>
                  ))}
              </TextField>
            )}
          />
          <TextField
            label={t('catalogue.commission')}
            inputMode="decimal"
            {...register('commissionPct')}
            error={!!err.commissionPct}
            helperText={err.commissionPct?.message ?? t('catalogue.commissionHint')}
            slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
          />
          <TextField
            label={t('catalogue.tax')}
            inputMode="decimal"
            {...register('taxPct')}
            error={!!err.taxPct}
            helperText={err.taxPct?.message ?? t('catalogue.taxHint')}
            slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
          />
          <TextField label={t('catalogue.sortOrder')} type="number" {...register('sortOrder', { valueAsNumber: true })} />
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('common.active')} />}
          />
          <Box className="sm:col-span-2">
            <Controller control={control} name="imageUrl" render={({ field }) => <ImageUploader value={field.value ?? []} onChange={field.onChange} folder="products" label={t('catalogue.image')} />} />
          </Box>
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="category-form" variant="contained" disabled={isLoading}>
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function CategoriesTab() {
  const { t } = useTranslation('admin');
  const [q, setQ] = useState('');
  const { data, isFetching, error, refetch } = useOpsCategoriesQuery(q ? { q } : undefined);
  const [del, d] = useOpsDeleteCategoryMutation();
  const run = useRun();
  const [editing, setEditing] = useState<CategoryRow | null | 'new'>(null);
  const [deleting, setDeleting] = useState<CategoryRow | null>(null);
  const columns: Column<CategoryRow>[] = [
    {
      key: 'name',
      header: t('catalogue.name'),
      render: (c) => (
        <Box>
          <strong>{c.parentName ? `${c.parentName} › ${c.name}` : c.name}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {c.nameKn ?? ''} {c.slug}
          </Typography>
        </Box>
      ),
    },
    { key: 'commission', header: t('catalogue.commission'), render: (c) => fmtBps(c.commissionBps), align: 'right' },
    { key: 'tax', header: t('catalogue.tax'), render: (c) => fmtBps(c.taxBps), align: 'right' },
    { key: 'products', header: t('catalogue.products'), render: (c) => c.productCount, align: 'right', hideOnMobile: true },
    { key: 'status', header: t('common.status'), render: (c) => <ActiveChip active={c.isActive} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (c) => (
        <Box className="flex justify-end">
          <Tooltip title={t('common.edit')}>
            <IconButton size="small" onClick={() => setEditing(c)} aria-label={t('common.edit')}>
              <EditOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('common.delete')}>
            <IconButton size="small" color="error" onClick={() => setDeleting(c)} aria-label={t('common.delete')}>
              <DeleteOutlineIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ),
    },
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={data}
        rowKey={(c) => c.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        emptyTitle={t('catalogue.noCategories')}
        toolbar={
          <>
            <SearchBox value={q} onChange={setQ} />
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
              {t('catalogue.addCategory')}
            </Button>
          </>
        }
      />
      <CategoryDialog open={!!editing} onClose={() => setEditing(null)} initial={editing === 'new' ? null : editing} all={data ?? []} />
      <ConfirmationDialog
        open={!!deleting}
        title={t('catalogue.deleteCategory', { name: deleting?.name ?? '' })}
        body={t('catalogue.deleteCategoryBody')}
        confirmLabel={t('common.delete')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={d.isLoading}
        onConfirm={(reason) => deleting && void run(() => del({ id: deleting.id, reason: reason! }).unwrap(), t('catalogue.deleted')).then((ok) => ok && setDeleting(null))}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

// ── Brands ──

interface BrandForm {
  name: string;
  slug: string;
  isLocal: boolean;
  logo: string[];
}

function BrandDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: BrandRow | null }) {
  const { t } = useTranslation('admin');
  const [save, { isLoading }] = useOpsSaveBrandMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, setError, setValue, watch, formState } = useForm<BrandForm>();
  const err = formState.errors;
  useEffect(() => {
    if (open) reset({ name: initial?.name ?? '', slug: initial?.slug ?? '', isLocal: initial?.isLocal ?? false, logo: initial?.logoUrl ? [initial.logoUrl] : [] });
  }, [open, initial, reset]);
  const name = watch('name');
  const slugTouched = !!formState.dirtyFields.slug;
  useEffect(() => {
    if (open && !initial && !slugTouched && name !== undefined) setValue('slug', slugFrom(name));
  }, [name, open, initial, slugTouched, setValue]);
  const submit = handleSubmit(async (f) => {
    const parsed = brandSchema.safeParse({ name: f.name, slug: f.slug, isLocal: f.isLocal });
    if (!parsed.success) {
      for (const [k, msgs] of Object.entries(parsed.error.flatten().fieldErrors)) setError(k as keyof BrandForm, { message: msgs?.[0] ?? t('ops.invalid') });
      return;
    }
    const ok = await run(() => save({ id: initial?.id, body: { ...parsed.data, logoUrl: f.logo[0] ?? null } }).unwrap(), t('common.saved'));
    if (ok) onClose();
  });
  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{initial ? t('catalogue.editBrand') : t('catalogue.addBrand')}</DialogTitle>
      <DialogContent>
        <form id="brand-form" onSubmit={submit} noValidate className="mt-2 grid gap-3">
          <TextField label={t('catalogue.name')} {...register('name')} error={!!err.name} helperText={err.name?.message} />
          <TextField label={t('catalogue.slug')} {...register('slug')} error={!!err.slug} helperText={err.slug?.message ?? t('catalogue.slugHint')} />
          <Controller
            control={control}
            name="isLocal"
            render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('catalogue.localBrand')} />}
          />
          <Controller control={control} name="logo" render={({ field }) => <ImageUploader value={field.value ?? []} onChange={field.onChange} folder="products" label={t('catalogue.logo')} />} />
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="brand-form" variant="contained" disabled={isLoading}>
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function BrandsTab({ lp }: { lp: ListParams }) {
  const { t } = useTranslation('admin');
  const { data, isFetching, error, refetch } = useOpsBrandsQuery(lp.query(['q', 'local']));
  const [del, d] = useOpsDeleteBrandMutation();
  const run = useRun();
  const [editing, setEditing] = useState<BrandRow | null | 'new'>(null);
  const [deleting, setDeleting] = useState<BrandRow | null>(null);
  const columns: Column<BrandRow>[] = [
    { key: 'name', header: t('catalogue.name'), render: (b) => <><strong>{b.name}</strong><Typography variant="caption" display="block" color="text.secondary">{b.slug}</Typography></> },
    { key: 'local', header: t('catalogue.localBrand'), render: (b) => (b.isLocal ? t('common.yes') : t('common.no')) },
    { key: 'products', header: t('catalogue.products'), render: (b) => b.productCount, align: 'right' },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (b) => (
        <Box className="flex justify-end">
          <IconButton size="small" onClick={() => setEditing(b)} aria-label={t('common.edit')}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" color="error" onClick={() => setDeleting(b)} aria-label={t('common.delete')}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Box>
      ),
    },
  ];
  return (
    <>
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(b) => b.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        emptyTitle={t('catalogue.noBrands')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />
            <SelectFilter
              label={t('catalogue.localBrand')}
              value={lp.get('local')}
              onChange={(local) => lp.set({ local })}
              options={[
                { value: 'true', label: t('common.yes') },
                { value: 'false', label: t('common.no') },
              ]}
            />
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
              {t('catalogue.addBrand')}
            </Button>
          </>
        }
      />
      <BrandDialog open={!!editing} onClose={() => setEditing(null)} initial={editing === 'new' ? null : editing} />
      <ConfirmationDialog
        open={!!deleting}
        title={t('catalogue.deleteBrand', { name: deleting?.name ?? '' })}
        body={t('catalogue.deleteBrandBody')}
        confirmLabel={t('common.delete')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={d.isLoading}
        onConfirm={(reason) => deleting && void run(() => del({ id: deleting.id, reason: reason! }).unwrap(), t('catalogue.deleted')).then((ok) => ok && setDeleting(null))}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
