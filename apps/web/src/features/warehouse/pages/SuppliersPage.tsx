import { useEffect, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, IconButton, InputAdornment, Switch, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import SearchIcon from '@mui/icons-material/Search';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supplierSchema } from '@santhe/shared';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useWhDeleteSupplierMutation, useWhSaveSupplierMutation, useWhSuppliersQuery } from '../api';
import type { Supplier } from '../types';
import { useDebounced } from './InventoryPage';

const blankToNull = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? null : v);
const s = supplierSchema.shape;
/** supplierSchema with empty optional fields treated as "not given". */
const supplierForm = z.object({
  name: s.name,
  contactName: z.preprocess(blankToNull, s.contactName),
  phone: z.preprocess(blankToNull, s.phone),
  email: z.preprocess(blankToNull, s.email),
  gstin: z.preprocess(blankToNull, s.gstin),
  address: z.preprocess(blankToNull, s.address),
  isActive: z.boolean(),
});
type SupplierFormIn = { name: string; contactName: string; phone: string; email: string; gstin: string; address: string; isActive: boolean };

export function SuppliersPage() {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const [search, setSearch] = useState('');
  const q = useDebounced(search.trim());
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const { data, isFetching, error, refetch } = useWhSuppliersQuery({ ...page, q: q || undefined, includeInactive: true });
  const [editing, setEditing] = useState<Supplier | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Supplier | null>(null);
  const [remove, { isLoading: removing }] = useWhDeleteSupplierMutation();

  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [q]);

  const columns: Column<Supplier>[] = [
    {
      key: 'name',
      header: t('suppliers.name'),
      render: (r) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {r.name}
          </Typography>
          {r.gstin && (
            <Typography variant="caption" color="text.secondary">
              {r.gstin}
            </Typography>
          )}
        </Box>
      ),
    },
    { key: 'contact', header: t('suppliers.contactName'), render: (r) => r.contactName ?? '—', hideOnMobile: true },
    { key: 'phone', header: t('suppliers.phone'), render: (r) => (r.phone ? <a href={`tel:${r.phone}`}>{r.phone}</a> : '—') },
    { key: 'pos', header: t('suppliers.pos'), align: 'right', render: (r) => r.purchaseOrders, hideOnMobile: true },
    { key: 'active', header: t('common.status'), render: (r) => <StatusChip status={r.isActive ? 'ACTIVE' : 'SUSPENDED'} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <Box className="flex justify-end">
          <IconButton aria-label={t('common.edit')} onClick={() => setEditing(r)}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton aria-label={t('common.delete')} onClick={() => setDeleting(r)}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Box>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader
        title={t('suppliers.title')}
        subtitle={t('suppliers.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
            {t('suppliers.add')}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={(p, size) => setPage({ page: p, pageSize: size })}
        emptyTitle={t('suppliers.empty')}
        toolbar={
          <TextField
            size="small"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.search')}
            sx={{ maxWidth: 320 }}
            slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          />
        }
      />
      <SupplierDialog value={editing} onClose={() => setEditing(null)} />
      <ConfirmationDialog
        open={!!deleting}
        destructive
        loading={removing}
        title={t('suppliers.deleteTitle', { name: deleting?.name ?? '' })}
        body={t('suppliers.deleteBody')}
        confirmLabel={t('common.delete')}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          remove({ id: deleting.id })
            .unwrap()
            .then(() => {
              toast(t('suppliers.deleted'), 'success');
              setDeleting(null);
            })
            .catch((err: unknown) => {
              toast(errorMessage(err), 'error');
              setDeleting(null);
            });
        }}
      />
    </Box>
  );
}

function SupplierDialog({ value, onClose }: { value: Supplier | 'new' | null; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const [save, { isLoading, error, reset: resetMutation }] = useWhSaveSupplierMutation();
  const { register, handleSubmit, reset, control, formState } = useForm<SupplierFormIn>({ resolver: zodResolver(supplierForm) });

  useEffect(() => {
    if (!value) return;
    resetMutation();
    const v = value === 'new' ? null : value;
    reset({
      name: v?.name ?? '',
      contactName: v?.contactName ?? '',
      phone: v?.phone ?? '',
      email: v?.email ?? '',
      gstin: v?.gstin ?? '',
      address: v?.address ?? '',
      isActive: v?.isActive ?? true,
    });
  }, [value, reset, resetMutation]);

  const submit = handleSubmit(async (raw) => {
    // The resolver has already validated and normalised (e.g. phone → +91…); values are the parsed output.
    const f = raw as unknown as z.infer<typeof supplierForm>;
    try {
      await save({ ...(value && value !== 'new' ? { id: value.id } : {}), ...f }).unwrap();
      toast(t('common.saved'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  });

  const e = formState.errors;
  return (
    <Dialog open={!!value} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{value === 'new' ? t('suppliers.add') : t('suppliers.edit')}</DialogTitle>
      <DialogContent>
        <Box component="form" id="wh-supplier-form" onSubmit={(ev) => void submit(ev)} className="grid gap-3 pt-2 sm:grid-cols-2">
          <TextField label={t('suppliers.name')} {...register('name')} error={!!e.name} helperText={e.name?.message} className="sm:col-span-2" autoFocus />
          <TextField label={t('suppliers.contactName')} {...register('contactName')} error={!!e.contactName} helperText={e.contactName?.message} />
          <TextField label={t('suppliers.phone')} {...register('phone')} error={!!e.phone} helperText={e.phone?.message} slotProps={{ htmlInput: { inputMode: 'tel' } }} />
          <TextField label={t('suppliers.email')} {...register('email')} error={!!e.email} helperText={e.email?.message} slotProps={{ htmlInput: { inputMode: 'email' } }} />
          <TextField label={t('suppliers.gstin')} {...register('gstin')} error={!!e.gstin} helperText={e.gstin?.message} />
          <TextField label={t('suppliers.address')} {...register('address')} error={!!e.address} multiline minRows={2} className="sm:col-span-2" />
          {value !== 'new' && (
            <Controller
              control={control}
              name="isActive"
              render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(_, v) => field.onChange(v)} />} label={t('suppliers.active')} />}
            />
          )}
          {error && (
            <Alert severity="error" className="sm:col-span-2">
              {errorMessage(error)}
            </Alert>
          )}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="wh-supplier-form" variant="contained" disabled={isLoading}>
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
