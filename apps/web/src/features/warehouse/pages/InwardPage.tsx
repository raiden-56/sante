import { useEffect, useMemo, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, IconButton, MenuItem, Stack, TextField, Typography } from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { formatINR, stockInwardSchema } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { EmptyState, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useWhInwardMutation, useWhPurchaseOrdersQuery, useWhSuppliersQuery } from '../api';
import { useWarehouse } from '../WarehouseLayout';
import { VariantLookup } from '../components/VariantLookup';
import { defaultBatchNumber, inwardPayloadItems, inwardTotalPaise, linesFromPurchaseOrder, type InwardLineForm } from '../logic/inward';
import type { LookupResult } from '../types';

export function InwardPage() {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const navigate = useNavigate();
  const { warehouseId } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const { data: suppliers } = useWhSuppliersQuery({ page: 1, pageSize: 100 });
  const { data: pos } = useWhPurchaseOrdersQuery({ warehouseId, open: true, page: 1, pageSize: 50 });
  const [inward, { isLoading, error, reset }] = useWhInwardMutation();

  const [supplierId, setSupplierId] = useState('');
  const [poId, setPoId] = useState(params.get('po') ?? '');
  const [lines, setLines] = useState<InwardLineForm[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const [done, setDone] = useState<{ units: number; batches: number } | null>(null);

  const po = useMemo(() => pos?.data.find((p) => p.id === poId) ?? null, [pos, poId]);

  // Selecting a PO pre-fills its supplier and the lines still to be received.
  useEffect(() => {
    if (!po) return;
    setSupplierId(po.supplier.id);
    setLines(linesFromPurchaseOrder(po.items));
  }, [po]);

  const choosePo = (id: string) => {
    setPoId(id);
    const next = new URLSearchParams(params);
    if (id) next.set('po', id);
    else next.delete('po');
    setParams(next, { replace: true });
    if (!id) setLines([]);
  };

  const addLookup = (r: LookupResult) => {
    setWarning(null);
    if (po && !po.items.some((i) => i.variantId === r.variant.id)) {
      setWarning(t('inward.notOnPo'));
      navigator.vibrate?.(200);
      return;
    }
    const idx = lines.findIndex((l) => l.variantId === r.variant.id);
    if (idx >= 0) {
      setLines((ls) => ls.map((l, i) => (i === idx ? { ...l, quantity: Number(l.quantity) + 1 } : l)));
      setWarning(t('inward.duplicate'));
      return;
    }
    const poItem = po?.items.find((i) => i.variantId === r.variant.id);
    setLines((ls) => [
      ...ls,
      {
        variantId: r.variant.id,
        productName: r.variant.productName,
        variantLabel: r.variant.label,
        sku: r.variant.sku,
        barcode: r.variant.barcode,
        quantity: 1,
        costRupees: poItem ? poItem.costPaise / 100 : 0,
        batchNumber: defaultBatchNumber(),
        mfgDate: '',
        expiryDate: '',
      },
    ]);
  };

  const update = (i: number, patch: Partial<InwardLineForm>) => setLines((ls) => ls.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const units = lines.reduce((s, l) => s + (Math.floor(Number(l.quantity)) || 0), 0);

  const submit = async () => {
    reset();
    const payload = { supplierId: supplierId || null, purchaseOrderId: poId || null, items: inwardPayloadItems(lines) };
    const parsed = stockInwardSchema.safeParse(payload);
    const datesOk = lines.every((l) => !l.mfgDate || !l.expiryDate || l.expiryDate > l.mfgDate);
    if (!parsed.success || !datesOk) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    try {
      const r = await inward({ warehouseId, ...payload }).unwrap();
      setDone({ units: r.units, batches: r.batches.length });
      toast(t('inward.success', { units: r.units, batches: r.batches.length }), 'success');
    } catch {
      /* inline */
    }
  };

  if (done) {
    return (
      <Box>
        <PageHeader title={t('inward.title')} />
        <EmptyState
          icon={<CheckCircleOutlineIcon fontSize="inherit" />}
          title={t('inward.success', { units: done.units, batches: done.batches })}
          action={
            <Box className="flex flex-wrap justify-center gap-2">
              <Button
                variant="contained"
                onClick={() => {
                  setDone(null);
                  setLines([]);
                  choosePo('');
                }}
              >
                {t('inward.receiveMore')}
              </Button>
              <Button variant="outlined" onClick={() => navigate('/warehouse/batches?tab=all')}>
                {t('inward.viewBatches')}
              </Button>
            </Box>
          }
        />
      </Box>
    );
  }

  return (
    <Box>
      <PageHeader title={t('inward.title')} subtitle={t('inward.subtitle')} />
      <Card sx={{ mb: 2 }}>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <TextField select label={t('inward.po')} value={poId} onChange={(e) => choosePo(e.target.value)}>
            <MenuItem value="">{t('inward.noPo')}</MenuItem>
            {pos?.data.map((p) => (
              <MenuItem key={p.id} value={p.id}>
                {p.poNumber} · {p.supplier.name} · {t(`po.statuses.${p.status}`)}
              </MenuItem>
            ))}
          </TextField>
          <TextField select label={t('inward.supplier')} value={supplierId} onChange={(e) => setSupplierId(e.target.value)} disabled={!!po}>
            <MenuItem value="">{t('inward.noSupplier')}</MenuItem>
            {suppliers?.data.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {s.name}
              </MenuItem>
            ))}
          </TextField>
          {po && (
            <Typography variant="body2" color="text.secondary" className="sm:col-span-2">
              {t('inward.poRemaining', { count: linesFromPurchaseOrder(po.items).length })}
            </Typography>
          )}
        </CardContent>
      </Card>

      <Card sx={{ mb: 2 }}>
        <CardContent>
          <Typography variant="h4" sx={{ mb: 1 }}>
            {t('inward.addLines')}
          </Typography>
          <VariantLookup onFound={addLookup} autoFocus />
          {warning && (
            <Alert severity="info" sx={{ mt: 1 }} onClose={() => setWarning(null)}>
              {warning}
            </Alert>
          )}
        </CardContent>
      </Card>

      <Typography variant="h4" sx={{ mb: 1 }}>
        {t('inward.lines')}
      </Typography>
      {lines.length === 0 ? (
        <Card>
          <EmptyState title={t('inward.noLines')} />
        </Card>
      ) : (
        <Stack spacing={1.5}>
          {lines.map((l, i) => {
            const qtyBad = invalid && !(Math.floor(Number(l.quantity)) > 0);
            const batchBad = invalid && !l.batchNumber.trim();
            const dateBad = invalid && !!l.mfgDate && !!l.expiryDate && l.expiryDate <= l.mfgDate;
            return (
              <Card key={`${l.variantId}-${i}`}>
                <CardContent>
                  <Box className="flex items-start justify-between gap-2">
                    <Box>
                      <Typography fontWeight={600}>
                        {l.productName} · {l.variantLabel}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {l.sku}
                        {l.barcode ? ` · ${l.barcode}` : ''}
                      </Typography>
                    </Box>
                    <IconButton aria-label={t('common.remove')} onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}>
                      <DeleteOutlineIcon />
                    </IconButton>
                  </Box>
                  <Box className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-5">
                    <TextField
                      size="small"
                      label={t('common.quantity')}
                      value={l.quantity}
                      error={qtyBad}
                      onChange={(e) => update(i, { quantity: Number(e.target.value.replace(/\D/g, '')) })}
                      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                    />
                    <TextField
                      size="small"
                      label={t('inward.cost')}
                      value={l.costRupees}
                      onChange={(e) => update(i, { costRupees: e.target.value.replace(/[^\d.]/g, '') })}
                      slotProps={{ htmlInput: { inputMode: 'decimal' } }}
                    />
                    <TextField size="small" label={t('inward.batch')} value={l.batchNumber} error={batchBad} onChange={(e) => update(i, { batchNumber: e.target.value })} />
                    <TextField size="small" type="date" label={t('inward.mfg')} value={l.mfgDate} onChange={(e) => update(i, { mfgDate: e.target.value })} slotProps={{ inputLabel: { shrink: true } }} />
                    <TextField
                      size="small"
                      type="date"
                      label={t('inward.expiry')}
                      value={l.expiryDate}
                      error={dateBad}
                      onChange={(e) => update(i, { expiryDate: e.target.value })}
                      slotProps={{ inputLabel: { shrink: true } }}
                    />
                  </Box>
                </CardContent>
              </Card>
            );
          })}
        </Stack>
      )}

      {invalid && (
        <Alert severity="warning" sx={{ mt: 2 }}>
          {t('inward.invalid')}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {errorMessage(error)}
        </Alert>
      )}
      <Box className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <Typography fontWeight={600}>{t('inward.totalCost', { amount: formatINR(inwardTotalPaise(lines)) })}</Typography>
        <Button variant="contained" size="large" disabled={lines.length === 0 || isLoading} onClick={() => void submit()}>
          {t('inward.submit', { count: units })}
        </Button>
      </Box>
    </Box>
  );
}
