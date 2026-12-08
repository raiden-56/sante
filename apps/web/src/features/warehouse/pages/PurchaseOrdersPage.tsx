import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Drawer,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatINR, purchaseOrderSchema, rupeesToPaise } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useWhCreatePurchaseOrderMutation, useWhPurchaseOrderQuery, useWhPurchaseOrdersQuery, useWhSetPoStatusMutation, useWhSuppliersQuery } from '../api';
import type { PoStatus, PurchaseOrder } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { VariantLookup } from '../components/VariantLookup';
import { fmtDate, istStart } from '../utils';

const STATUSES: PoStatus[] = ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'];
const TONE: Record<PoStatus, 'default' | 'info' | 'warning' | 'success' | 'error'> = {
  DRAFT: 'default',
  ORDERED: 'info',
  PARTIALLY_RECEIVED: 'warning',
  RECEIVED: 'success',
  CANCELLED: 'error',
};

export function PoStatusChip({ status }: { status: PoStatus }) {
  const { t } = useTranslation('warehouse');
  return <Chip size="small" variant="outlined" color={TONE[status]} label={t(`po.statuses.${status}`)} />;
}

export function PurchaseOrdersPage() {
  const { t, i18n } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [status, setStatus] = useState<PoStatus | ''>('');
  const [page, setPage] = useState({ page: 1, pageSize: 20 });
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const { data, isFetching, error, refetch } = useWhPurchaseOrdersQuery({ warehouseId, ...page, status: status || undefined });

  useEffect(() => setPage((p) => ({ ...p, page: 1 })), [status]);

  const columns: Column<PurchaseOrder>[] = [
    { key: 'number', header: t('po.columns.number'), render: (p) => <Typography fontFamily="monospace" fontWeight={600}>{p.poNumber}</Typography> },
    { key: 'supplier', header: t('po.columns.supplier'), render: (p) => p.supplier.name },
    { key: 'status', header: t('common.status'), render: (p) => <PoStatusChip status={p.status} /> },
    { key: 'expected', header: t('po.columns.expected'), render: (p) => fmtDate(p.expectedAt, i18n.language), hideOnMobile: true },
    { key: 'received', header: t('po.columns.received'), align: 'right', render: (p) => `${p.receivedQty} / ${p.orderedQty}` },
    { key: 'total', header: t('po.columns.total'), align: 'right', render: (p) => formatINR(p.totalPaise) },
  ];

  return (
    <Box>
      <PageHeader
        title={t('po.title')}
        subtitle={t('po.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
            {t('po.create')}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(p) => p.id}
        loading={isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={(p, s) => setPage({ page: p, pageSize: s })}
        onRowClick={(p) => setOpenId(p.id)}
        emptyTitle={t('po.empty')}
        toolbar={
          <TextField select size="small" label={t('common.status')} value={status} onChange={(e) => setStatus(e.target.value as PoStatus | '')} sx={{ minWidth: 180 }}>
            <MenuItem value="">{t('common.all')}</MenuItem>
            {STATUSES.map((s) => (
              <MenuItem key={s} value={s}>
                {t(`po.statuses.${s}`)}
              </MenuItem>
            ))}
          </TextField>
        }
      />
      <CreatePoDialog open={creating} onClose={() => setCreating(false)} onCreated={(id) => setOpenId(id)} />
      <PoDrawer poId={openId} onClose={() => setOpenId(null)} />
    </Box>
  );
}

interface PoLineForm {
  variantId: string;
  label: string;
  qty: number | string;
  cost: number | string;
}
interface PoForm {
  supplierId: string;
  expectedAt: string;
  lines: PoLineForm[];
}

function CreatePoDialog({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const { data: suppliers } = useWhSuppliersQuery({ page: 1, pageSize: 100 }, { skip: !open });
  const [create, { isLoading, error, reset: resetMutation }] = useWhCreatePurchaseOrderMutation();
  const { register, control, handleSubmit, reset, watch, setValue, getValues } = useForm<PoForm>({ defaultValues: { supplierId: '', expectedAt: '', lines: [] } });
  const { fields, append, remove } = useFieldArray({ control, name: 'lines' });
  const [invalid, setInvalid] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    reset({ supplierId: '', expectedAt: '', lines: [] });
    resetMutation();
    setInvalid(null);
  }, [open, reset, resetMutation]);

  const lines = watch('lines');
  const total = lines.reduce((s, l) => s + (Math.floor(Number(l.qty)) || 0) * rupeesToPaise(Number(l.cost) || 0), 0);

  const submit = handleSubmit(async (f) => {
    const payload = {
      supplierId: f.supplierId,
      expectedAt: f.expectedAt ? istStart(f.expectedAt) : null,
      items: f.lines.map((l) => ({ variantId: l.variantId, qty: Math.floor(Number(l.qty)), costPaise: rupeesToPaise(Number(l.cost) || 0) })),
    };
    const parsed = purchaseOrderSchema.safeParse(payload);
    if (!parsed.success) {
      setInvalid(Object.values(parsed.error.flatten().fieldErrors).flat()[0] ?? parsed.error.issues[0]?.message ?? 'Invalid');
      return;
    }
    setInvalid(null);
    try {
      const po = await create({ warehouseId, ...payload }).unwrap();
      toast(t('po.created', { number: po.poNumber }), 'success');
      onClose();
      onCreated(po.id);
    } catch {
      /* inline */
    }
  });

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="md">
      <DialogTitle>{t('po.create')}</DialogTitle>
      <DialogContent>
        <Box component="form" id="wh-po-form" onSubmit={(e) => void submit(e)} className="grid gap-3 pt-2">
          <Box className="grid gap-3 sm:grid-cols-2">
            <Controller
              control={control}
              name="supplierId"
              render={({ field }) => (
                <TextField select label={t('po.supplier')} value={field.value} onChange={(e) => field.onChange(e.target.value)} onBlur={field.onBlur}>
                  {suppliers?.data
                    .filter((s) => s.isActive)
                    .map((s) => (
                      <MenuItem key={s.id} value={s.id}>
                        {s.name}
                      </MenuItem>
                    ))}
                </TextField>
              )}
            />
            <TextField type="date" label={t('po.expectedAt')} {...register('expectedAt')} slotProps={{ inputLabel: { shrink: true } }} />
          </Box>
          <Typography variant="h5">{t('po.lines')}</Typography>
          <VariantLookup
            label={t('po.pickVariant')}
            autoFocus={false}
            onFound={(r) => {
              const idx = getValues('lines').findIndex((l) => l.variantId === r.variant.id);
              if (idx >= 0) setValue(`lines.${idx}.qty`, (Math.floor(Number(getValues(`lines.${idx}.qty`))) || 0) + 1);
              else append({ variantId: r.variant.id, label: `${r.variant.productName} · ${r.variant.label} (${r.variant.sku})`, qty: 1, cost: '' });
            }}
          />
          <Stack spacing={1}>
            {fields.map((f, i) => (
              <Box key={f.id} className="grid grid-cols-[1fr_auto] items-center gap-2 sm:grid-cols-[1fr_90px_120px_auto]" sx={{ borderBottom: 1, borderColor: 'divider', pb: 1 }}>
                <Typography variant="body2" fontWeight={600} className="col-span-2 sm:col-span-1">
                  {f.label}
                </Typography>
                <TextField size="small" label={t('po.qty')} {...register(`lines.${i}.qty`)} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
                <TextField size="small" label={t('po.cost')} {...register(`lines.${i}.cost`)} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
                <IconButton aria-label={t('common.remove')} onClick={() => remove(i)}>
                  <DeleteOutlineIcon />
                </IconButton>
              </Box>
            ))}
          </Stack>
          <Typography fontWeight={700} textAlign="right">
            {t('common.total')}: {formatINR(total)}
          </Typography>
          {invalid && <Alert severity="warning">{invalid}</Alert>}
          {error && <Alert severity="error">{errorMessage(error)}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="wh-po-form" variant="contained" disabled={isLoading || fields.length === 0}>
          {t('po.create')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function PoDrawer({ poId, onClose }: { poId: string | null; onClose: () => void }) {
  const { t, i18n } = useTranslation('warehouse');
  const toast = useToast();
  const navigate = useNavigate();
  const { warehouseId } = useWarehouse();
  const { data: po, isLoading, error, refetch } = useWhPurchaseOrderQuery({ warehouseId, poId: poId ?? '' }, { skip: !poId });
  const [setStatus, { isLoading: saving }] = useWhSetPoStatusMutation();
  const [confirmCancel, setConfirmCancel] = useState(false);

  const change = (status: 'ORDERED' | 'CANCELLED') =>
    po &&
    setStatus({ warehouseId, poId: po.id, status })
      .unwrap()
      .then(() => {
        toast(t('po.updated'), 'success');
        setConfirmCancel(false);
      })
      .catch((err: unknown) => toast(errorMessage(err), 'error'));

  return (
    <Drawer anchor="right" open={!!poId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 520 } } } }}>
      <Box className="flex items-center justify-between gap-2 p-3">
        <Typography variant="h4">{t('po.detail')}</Typography>
        <IconButton onClick={onClose} aria-label={t('common.close')}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box sx={{ px: 2, pb: 3 }}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading || !po ? (
          <LoadingSkeleton variant="detail" />
        ) : (
          <Stack spacing={2}>
            <Box>
              <Box className="flex flex-wrap items-center gap-2">
                <Typography variant="h3" sx={{ fontFamily: 'monospace' }}>
                  {po.poNumber}
                </Typography>
                <PoStatusChip status={po.status} />
              </Box>
              <Typography color="text.secondary">
                {po.supplier.name} · {t('po.expectedAt')}: {fmtDate(po.expectedAt, i18n.language)}
              </Typography>
              {po.createdBy && (
                <Typography variant="caption" color="text.secondary">
                  {t('po.createdBy', { name: po.createdBy })} · {fmtDate(po.createdAt, i18n.language, true)}
                </Typography>
              )}
            </Box>
            <Card>
              <CardContent>
                {po.items.map((i) => (
                  <Box key={i.variantId} className="flex items-center justify-between gap-2 py-1">
                    <Box>
                      <Typography variant="body2" fontWeight={600}>
                        {i.productName} · {i.variantLabel}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {i.sku} · {formatINR(i.costPaise)}
                      </Typography>
                    </Box>
                    <Box textAlign="right">
                      <Typography variant="body2">
                        {t('po.ordered')}: {i.qty}
                      </Typography>
                      <Typography variant="caption" color={i.receivedQty >= i.qty ? 'success.main' : 'text.secondary'}>
                        {t('po.received')}: {i.receivedQty}
                      </Typography>
                    </Box>
                  </Box>
                ))}
                <Box className="mt-2 flex justify-between">
                  <Typography fontWeight={700}>{t('common.total')}</Typography>
                  <Typography fontWeight={700}>{formatINR(po.totalPaise)}</Typography>
                </Box>
              </CardContent>
            </Card>
            <Box className="flex flex-wrap gap-2">
              {po.status === 'DRAFT' && (
                <Button variant="contained" disabled={saving} onClick={() => void change('ORDERED')}>
                  {t('po.markOrdered')}
                </Button>
              )}
              {(po.status === 'ORDERED' || po.status === 'PARTIALLY_RECEIVED') && (
                <Button variant="contained" onClick={() => navigate(`/warehouse/inward?po=${po.id}`)}>
                  {t('po.receive')}
                </Button>
              )}
              {(po.status === 'DRAFT' || po.status === 'ORDERED') && (
                <Button color="error" variant="outlined" disabled={saving} onClick={() => setConfirmCancel(true)}>
                  {t('po.cancel')}
                </Button>
              )}
            </Box>
          </Stack>
        )}
      </Box>
      <ConfirmationDialog
        open={confirmCancel}
        destructive
        loading={saving}
        title={t('po.cancelTitle', { number: po?.poNumber ?? '' })}
        body={t('po.cancelBody')}
        confirmLabel={t('po.cancel')}
        onClose={() => setConfirmCancel(false)}
        onConfirm={() => void change('CANCELLED')}
      />
    </Drawer>
  );
}
