import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Switch,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { formatINR, listingSchema, paiseToRupees, rupeesToPaise, stockAdjustSchema } from '@santhe/shared';
import { useTranslation } from 'react-i18next';
import { errorCode, errorMessage } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { useWhAdjustMutation, useWhMarkDamagedMutation, useWhUpsertListingMutation, warehouseApi } from '../api';
import { useAppDispatch } from '@/app/store';
import type { InventoryRow, LookupResult } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { VariantLookup } from './VariantLookup';

// ───────── Listing (create / edit) ─────────

const listingForm = z.object({
  price: z.coerce.number().positive(),
  discountPct: z.coerce.number().min(0).max(90),
  availableQty: z.coerce.number().int().min(0),
  lowStockAt: z.coerce.number().int().min(0),
  binLocation: z.string().trim().max(30),
  isListed: z.boolean(),
});
type ListingForm = z.infer<typeof listingForm>;

interface ListingTarget {
  variantId: string;
  productName: string;
  variantLabel: string;
  sku: string;
  mrpPaise: number;
  row: InventoryRow | null;
  basePricePaise?: number;
}

export function listingTargetFromRow(row: InventoryRow): ListingTarget {
  return { variantId: row.variantId, productName: row.productName, variantLabel: row.variantLabel, sku: row.sku, mrpPaise: row.mrpPaise, row };
}

export function listingTargetFromLookup(r: LookupResult): ListingTarget {
  return {
    variantId: r.variant.id,
    productName: r.variant.productName,
    variantLabel: r.variant.label,
    sku: r.variant.sku,
    mrpPaise: r.variant.mrpPaise,
    basePricePaise: r.variant.basePricePaise,
    row: r.inventory,
  };
}

export function ListingDialog({ target, onClose }: { target: ListingTarget | null; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const [save, { isLoading, error, reset: resetMutation }] = useWhUpsertListingMutation();
  const { register, handleSubmit, reset, control, setError, formState } = useForm<ListingForm>({ resolver: zodResolver(listingForm) });

  useEffect(() => {
    if (!target) return;
    resetMutation();
    const r = target.row;
    reset({
      price: paiseToRupees(r?.pricePaise ?? target.basePricePaise ?? target.mrpPaise),
      discountPct: (r?.discountBps ?? 0) / 100,
      availableQty: r?.availableQty ?? 0,
      lowStockAt: r?.lowStockAt ?? 10,
      binLocation: r?.binLocation ?? '',
      isListed: r?.isListed ?? true,
    });
  }, [target, reset, resetMutation]);

  const submit = handleSubmit(async (f) => {
    if (!target) return;
    const pricePaise = rupeesToPaise(f.price);
    if (pricePaise > target.mrpPaise) {
      setError('price', { message: t('inventory.listing.priceAboveMrp') });
      return;
    }
    const payload = listingSchema.parse({
      variantId: target.variantId,
      pricePaise,
      discountBps: Math.round(f.discountPct * 100),
      availableQty: f.availableQty,
      lowStockAt: f.lowStockAt,
      isListed: f.isListed,
      binLocation: f.binLocation || null,
    });
    try {
      await save({ warehouseId, ...payload }).unwrap();
      toast(target.row ? t('common.saved') : t('inventory.addDialog.done'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  });

  const e = formState.errors;
  return (
    <Dialog open={!!target} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{target?.row ? t('inventory.edit') : t('inventory.addDialog.title')}</DialogTitle>
      <DialogContent>
        {target && (
          <Box component="form" id="wh-listing-form" onSubmit={(ev) => void submit(ev)} sx={{ pt: 1 }}>
            <Typography fontWeight={600}>
              {target.productName} · {target.variantLabel}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {target.sku} · {t('inventory.listing.mrp', { mrp: formatINR(target.mrpPaise) })}
            </Typography>
            <Box className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <TextField label={t('inventory.listing.price')} {...register('price')} error={!!e.price} helperText={e.price?.message} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
              <TextField label={t('inventory.listing.discount')} {...register('discountPct')} error={!!e.discountPct} slotProps={{ htmlInput: { inputMode: 'decimal' } }} />
              <TextField
                label={t('inventory.listing.available')}
                {...register('availableQty')}
                error={!!e.availableQty}
                helperText={t('inventory.listing.availableHint')}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
              />
              <TextField label={t('inventory.listing.lowStockAt')} {...register('lowStockAt')} error={!!e.lowStockAt} slotProps={{ htmlInput: { inputMode: 'numeric' } }} />
              <TextField label={t('inventory.listing.bin')} {...register('binLocation')} error={!!e.binLocation} placeholder="A-02-3" />
              <Controller
                control={control}
                name="isListed"
                render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(_, v) => field.onChange(v)} />} label={t('inventory.listing.listed')} />}
              />
            </Box>
            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {errorMessage(error)}
              </Alert>
            )}
          </Box>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="wh-listing-form" variant="contained" disabled={isLoading}>
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Dialog to add a product by barcode/SKU, then edit its listing. */
export function AddProductDialog({ open, onClose, onFound }: { open: boolean; onClose: () => void; onFound: (r: LookupResult) => void }) {
  const { t } = useTranslation('warehouse');
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('inventory.addDialog.title')}</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 1 }}>
          <VariantLookup label={t('inventory.addDialog.lookup')} onFound={onFound} />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </DialogActions>
    </Dialog>
  );
}

// ───────── Adjust ─────────

type AdjustType = 'ADJUSTMENT' | 'INWARD' | 'RETURN' | 'DAMAGED' | 'EXPIRED';
const ADD_TYPES: AdjustType[] = ['ADJUSTMENT', 'INWARD', 'RETURN'];
const REMOVE_TYPES: AdjustType[] = ['ADJUSTMENT', 'DAMAGED', 'EXPIRED'];

export function AdjustDialog({ row, onClose }: { row: InventoryRow | null; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const dispatch = useAppDispatch();
  const { warehouseId } = useWarehouse();
  const [adjust, { isLoading, error, reset }] = useWhAdjustMutation();
  const [dir, setDir] = useState<'add' | 'remove'>('add');
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<AdjustType>('ADJUSTMENT');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!row) return;
    setDir('add');
    setAmount('');
    setType('ADJUSTMENT');
    setReason('');
    setInvalid(false);
    reset();
  }, [row?.id, reset]); // eslint-disable-line react-hooks/exhaustive-deps

  const stale = errorCode(error) === 'STALE_VERSION';

  const submit = async () => {
    if (!row) return;
    const qty = Math.floor(Number(amount));
    const parsed = stockAdjustSchema.safeParse({ variantId: row.variantId, delta: dir === 'add' ? qty : -qty, type, reason, expectedVersion: row.version });
    if (!parsed.success || !qty) {
      setInvalid(true);
      return;
    }
    try {
      await adjust({ warehouseId, ...parsed.data }).unwrap();
      toast(t('inventory.adjustDialog.done'), 'success');
      onClose();
    } catch (err) {
      if (errorCode(err) === 'STALE_VERSION') dispatch(warehouseApi.util.invalidateTags([{ type: 'Inventory', id: 'LIST' }]));
    }
  };

  const types = dir === 'add' ? ADD_TYPES : REMOVE_TYPES;
  return (
    <Dialog open={!!row} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('inventory.adjustDialog.title')}</DialogTitle>
      <DialogContent>
        {row && (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Box>
              <Typography fontWeight={600}>
                {row.productName} · {row.variantLabel}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {t('inventory.adjustDialog.current', { qty: row.availableQty })}
              </Typography>
            </Box>
            <ToggleButtonGroup
              exclusive
              fullWidth
              value={dir}
              onChange={(_, v: 'add' | 'remove' | null) => {
                if (!v) return;
                setDir(v);
                setType('ADJUSTMENT');
              }}
              aria-label={t('inventory.adjustDialog.direction')}
            >
              <ToggleButton value="add">{t('inventory.adjustDialog.add')}</ToggleButton>
              <ToggleButton value="remove">{t('inventory.adjustDialog.remove')}</ToggleButton>
            </ToggleButtonGroup>
            <TextField
              label={t('inventory.adjustDialog.amount')}
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
              error={invalid && !Number(amount)}
              slotProps={{ htmlInput: { inputMode: 'numeric' } }}
              autoFocus
            />
            <TextField select label={t('inventory.adjustDialog.type')} value={type} onChange={(e) => setType(e.target.value as AdjustType)}>
              {types.map((ty) => (
                <MenuItem key={ty} value={ty}>
                  {t(`inventory.adjustDialog.types.${ty}`)}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label={t('inventory.adjustDialog.reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              error={invalid && reason.trim().length < 3}
              multiline
              minRows={2}
            />
            {error && <Alert severity={stale ? 'warning' : 'error'}>{stale ? t('inventory.adjustDialog.stale') : errorMessage(error)}</Alert>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={() => void submit()} disabled={isLoading}>
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ───────── Damage ─────────

export interface DamageTarget {
  variantId: string;
  productName: string;
  variantLabel: string;
  availableQty: number;
}

/** Record damaged units. Without a preset item the user first scans / searches it. */
export function DamageDialog({ open, target, onClose }: { open: boolean; target: DamageTarget | null; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const [markDamaged, { isLoading, error, reset }] = useWhMarkDamagedMutation();
  const [picked, setPicked] = useState<DamageTarget | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPicked(target);
    setQty('');
    setReason('');
    setInvalid(false);
    reset();
  }, [open, target, reset]);

  const submit = async () => {
    if (!picked) return;
    const n = Math.floor(Number(qty));
    if (!n || n < 1 || reason.trim().length < 3) {
      setInvalid(true);
      return;
    }
    try {
      await markDamaged({ warehouseId, variantId: picked.variantId, qty: n, reason: reason.trim() }).unwrap();
      toast(t('inventory.damageDialog.done'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  };

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('inventory.damageDialog.title')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {t('inventory.damageDialog.body')}
          </Typography>
          {!picked ? (
            <VariantLookup
              label={t('damaged.pickItem')}
              onFound={(r) =>
                setPicked({ variantId: r.variant.id, productName: r.variant.productName, variantLabel: r.variant.label, availableQty: r.inventory?.availableQty ?? 0 })
              }
            />
          ) : (
            <>
              <Box>
                <Typography fontWeight={600}>
                  {picked.productName} · {picked.variantLabel}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {t('inventory.adjustDialog.current', { qty: picked.availableQty })}
                </Typography>
              </Box>
              <TextField
                label={t('inventory.damageDialog.qty')}
                value={qty}
                onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
                error={invalid && !Number(qty)}
                slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                autoFocus
              />
              <TextField
                label={t('inventory.damageDialog.reason')}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                error={invalid && reason.trim().length < 3}
                multiline
                minRows={2}
              />
            </>
          )}
          {error && <Alert severity="error">{errorMessage(error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" color="error" onClick={() => void submit()} disabled={isLoading || !picked}>
          {t('inventory.damage')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
