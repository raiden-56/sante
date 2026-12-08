import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  InputAdornment,
  MenuItem,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useTranslation } from 'react-i18next';
import { COUPON_TYPES, couponSchema } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ImageUploader } from '@/shared/components/ImageUploader';
import {
  useOpsCouponsQuery,
  useOpsDeleteCouponMutation,
  useOpsDeletePromotionMutation,
  useOpsPromotionsQuery,
  useOpsSaveCouponMutation,
  useOpsSavePromotionMutation,
  useOpsShopsQuery,
  type CouponRow,
  type LiveState,
  type Placement,
  type PromotionRow,
} from '../../api/opsApi';
import type { useListParams } from '../../hooks/useListParams';
import { fmtBps, fmtDateTime, formatINR } from '../../utils/format';
import { SearchBox, SelectFilter, useRun } from './ui';
import { bpsToPct, isoToLocalInput, localInputToIso, paiseToRupeeString, pctToBps, rupeesToPaiseOrNull } from './opsUtils';

type ListParams = ReturnType<typeof useListParams>;

function StateChip({ state, active }: { state: LiveState; active: boolean }) {
  const { t } = useTranslation('admin');
  if (!active) return <Chip size="small" variant="outlined" label={t('common.inactive')} />;
  const color = state === 'live' ? 'success' : state === 'scheduled' ? 'info' : 'default';
  return <Chip size="small" variant="outlined" color={color} label={t(`marketing.states.${state}`)} />;
}

// ── Coupons ──

interface CouponForm {
  code: string;
  description: string;
  type: CouponRow['type'];
  valuePct: string;
  flat: string;
  maxDiscount: string;
  minOrder: string;
  usageLimit: string;
  perUserLimit: string;
  sourceType: '' | 'WAREHOUSE' | 'SHOP';
  shopId: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

function couponToForm(c: CouponRow | null): CouponForm {
  const now = new Date();
  return {
    code: c?.code ?? '',
    description: c?.description ?? '',
    type: c?.type ?? 'FLAT',
    valuePct: bpsToPct(c?.valueBps ?? 0),
    flat: paiseToRupeeString(c?.flatPaise ?? 0),
    maxDiscount: paiseToRupeeString(c?.maxDiscountPaise),
    minOrder: paiseToRupeeString(c?.minOrderPaise ?? 0),
    usageLimit: c?.usageLimit != null ? String(c.usageLimit) : '',
    perUserLimit: String(c?.perUserLimit ?? 1),
    sourceType: c?.sourceType ?? '',
    shopId: c?.shopId ?? '',
    startsAt: isoToLocalInput(c?.startsAt ?? now.toISOString()),
    endsAt: isoToLocalInput(c?.endsAt ?? new Date(now.getTime() + 30 * 86_400_000).toISOString()),
    isActive: c?.isActive ?? true,
  };
}

function CouponDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: CouponRow | null }) {
  const { t } = useTranslation('admin');
  const [save, { isLoading }] = useOpsSaveCouponMutation();
  const { data: shops } = useOpsShopsQuery({ status: 'APPROVED', pageSize: 100 }, { skip: !open });
  const run = useRun();
  const { register, control, handleSubmit, reset, watch, setError, formState } = useForm<CouponForm>();
  const err = formState.errors;
  useEffect(() => {
    if (open) reset(couponToForm(initial));
  }, [open, initial, reset]);
  const type = watch('type');

  const submit = handleSubmit(async (f) => {
    const body = {
      code: f.code,
      description: f.description,
      type: f.type,
      valueBps: f.type === 'PERCENT' ? pctToBps(f.valuePct) ?? -1 : 0,
      flatPaise: f.type === 'FLAT' ? rupeesToPaiseOrNull(f.flat) ?? -1 : 0,
      maxDiscountPaise: f.type === 'PERCENT' ? rupeesToPaiseOrNull(f.maxDiscount) : null,
      minOrderPaise: rupeesToPaiseOrNull(f.minOrder) ?? 0,
      usageLimit: f.usageLimit ? Number(f.usageLimit) : null,
      perUserLimit: Number(f.perUserLimit) || 1,
      sourceType: f.shopId ? 'SHOP' : f.sourceType || null,
      shopId: f.shopId || null,
      startsAt: localInputToIso(f.startsAt) ?? '',
      endsAt: localInputToIso(f.endsAt) ?? '',
      isActive: f.isActive,
    };
    const parsed = couponSchema.safeParse(body);
    const map: Record<string, keyof CouponForm> = { valueBps: 'valuePct', flatPaise: 'flat', maxDiscountPaise: 'maxDiscount', minOrderPaise: 'minOrder' };
    if (!parsed.success) {
      for (const [k, msgs] of Object.entries(parsed.error.flatten().fieldErrors)) setError(map[k] ?? (k as keyof CouponForm), { message: msgs?.[0] ?? t('ops.invalid') });
      return;
    }
    const v = parsed.data;
    if (!(v.endsAt > v.startsAt)) return setError('endsAt', { message: t('marketing.endAfterStart') });
    if (v.type === 'PERCENT' && !(v.valueBps > 0)) return setError('valuePct', { message: t('marketing.enterPercent') });
    if (v.type === 'FLAT' && !(v.flatPaise > 0)) return setError('flat', { message: t('marketing.enterFlat') });
    const ok = await run(
      () => save({ id: initial?.id, body: { ...v, startsAt: v.startsAt.toISOString(), endsAt: v.endsAt.toISOString() } }).unwrap(),
      t('common.saved'),
    );
    if (ok) onClose();
  });

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial ? t('marketing.editCoupon') : t('marketing.addCoupon')}</DialogTitle>
      <DialogContent>
        <form id="coupon-form" onSubmit={submit} noValidate className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label={t('marketing.code')} {...register('code')} error={!!err.code} helperText={err.code?.message ?? t('marketing.codeHint')} slotProps={{ htmlInput: { style: { textTransform: 'uppercase' } } }} />
          <Controller
            control={control}
            name="type"
            render={({ field }) => (
              <TextField select label={t('marketing.type')} {...field}>
                {COUPON_TYPES.map((c) => (
                  <MenuItem key={c} value={c}>
                    {t(`marketing.types.${c}`)}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <TextField label={t('marketing.description')} {...register('description')} error={!!err.description} helperText={err.description?.message} className="sm:col-span-2" />
          {type === 'PERCENT' && (
            <>
              <TextField
                label={t('marketing.percent')}
                inputMode="decimal"
                {...register('valuePct')}
                error={!!err.valuePct}
                helperText={err.valuePct?.message}
                slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
              />
              <TextField
                label={t('marketing.maxDiscount')}
                inputMode="decimal"
                {...register('maxDiscount')}
                error={!!err.maxDiscount}
                helperText={err.maxDiscount?.message ?? t('marketing.optional')}
                slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
              />
            </>
          )}
          {type === 'FLAT' && (
            <TextField
              label={t('marketing.flat')}
              inputMode="decimal"
              {...register('flat')}
              error={!!err.flat}
              helperText={err.flat?.message}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
            />
          )}
          <TextField
            label={t('marketing.minOrder')}
            inputMode="decimal"
            {...register('minOrder')}
            error={!!err.minOrder}
            helperText={err.minOrder?.message}
            slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
          />
          <TextField label={t('marketing.usageLimit')} type="number" {...register('usageLimit')} helperText={err.usageLimit?.message ?? t('marketing.unlimitedHint')} error={!!err.usageLimit} />
          <TextField label={t('marketing.perUser')} type="number" {...register('perUserLimit')} error={!!err.perUserLimit} helperText={err.perUserLimit?.message} />
          <Controller
            control={control}
            name="sourceType"
            render={({ field }) => (
              <TextField select label={t('marketing.validOn')} {...field}>
                <MenuItem value="">{t('marketing.allOrders')}</MenuItem>
                <MenuItem value="WAREHOUSE">{t('marketing.warehouseOrders')}</MenuItem>
                <MenuItem value="SHOP">{t('marketing.shopOrders')}</MenuItem>
              </TextField>
            )}
          />
          <Controller
            control={control}
            name="shopId"
            render={({ field }) => (
              <TextField select label={t('marketing.shop')} {...field} helperText={t('marketing.shopHint')}>
                <MenuItem value="">{t('marketing.anyShop')}</MenuItem>
                {(shops?.data ?? []).map((s) => (
                  <MenuItem key={s.id} value={s.id}>
                    {s.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <TextField label={t('marketing.startsAt')} type="datetime-local" {...register('startsAt')} error={!!err.startsAt} helperText={err.startsAt?.message} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label={t('marketing.endsAt')} type="datetime-local" {...register('endsAt')} error={!!err.endsAt} helperText={err.endsAt?.message} slotProps={{ inputLabel: { shrink: true } }} />
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('common.active')} />}
          />
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="coupon-form" variant="contained" disabled={isLoading}>
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function couponValue(c: CouponRow, t: (k: string, o?: Record<string, unknown>) => string) {
  if (c.type === 'PERCENT') return `${fmtBps(c.valueBps)}${c.maxDiscountPaise ? ` (${t('marketing.upTo', { amount: formatINR(c.maxDiscountPaise) })})` : ''}`;
  if (c.type === 'FLAT') return formatINR(c.flatPaise);
  return t('marketing.types.FREE_DELIVERY');
}

export function CouponsTab({ lp }: { lp: ListParams }) {
  const { t } = useTranslation('admin');
  const { data, isFetching, error, refetch } = useOpsCouponsQuery(lp.query(['q', 'state']));
  const [del, d] = useOpsDeleteCouponMutation();
  const run = useRun();
  const [editing, setEditing] = useState<CouponRow | null | 'new'>(null);
  const [deleting, setDeleting] = useState<CouponRow | null>(null);
  const columns: Column<CouponRow>[] = [
    { key: 'code', header: t('marketing.code'), render: (c) => <><strong>{c.code}</strong><Typography variant="caption" display="block" color="text.secondary">{c.description}</Typography></> },
    { key: 'value', header: t('marketing.value'), render: (c) => couponValue(c, t) },
    { key: 'min', header: t('marketing.minOrder'), render: (c) => formatINR(c.minOrderPaise), hideOnMobile: true },
    { key: 'scope', header: t('marketing.validOn'), render: (c) => c.shopName ?? (c.sourceType ? t(`marketing.scope.${c.sourceType}`) : t('marketing.allOrders')), hideOnMobile: true },
    { key: 'used', header: t('marketing.used'), render: (c) => `${c.usedCount}${c.usageLimit ? ` / ${c.usageLimit}` : ''}`, align: 'right' },
    { key: 'dates', header: t('marketing.period'), render: (c) => `${fmtDateTime(c.startsAt)} – ${fmtDateTime(c.endsAt)}`, hideOnMobile: true },
    { key: 'state', header: t('common.status'), render: (c) => <StateChip state={c.state} active={c.isActive} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (c) => (
        <Box className="flex justify-end">
          <IconButton size="small" onClick={() => setEditing(c)} aria-label={t('common.edit')}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" color="error" onClick={() => setDeleting(c)} aria-label={t('common.delete')}>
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
        rowKey={(c) => c.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        emptyTitle={t('marketing.noCoupons')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />
            <SelectFilter label={t('common.status')} value={lp.get('state')} onChange={(state) => lp.set({ state })} options={(['live', 'scheduled', 'expired'] as const).map((s) => ({ value: s, label: t(`marketing.states.${s}`) }))} />
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
              {t('marketing.addCoupon')}
            </Button>
          </>
        }
      />
      <CouponDialog open={!!editing} onClose={() => setEditing(null)} initial={editing === 'new' ? null : editing} />
      <ConfirmationDialog
        open={!!deleting}
        title={t('marketing.deleteCoupon', { code: deleting?.code ?? '' })}
        body={t('marketing.deleteCouponBody')}
        confirmLabel={t('common.delete')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={d.isLoading}
        onConfirm={(reason) => deleting && void run(() => del({ id: deleting.id, reason: reason! }).unwrap(), t('marketing.deleted')).then((ok) => ok && setDeleting(null))}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}

// ── Promotions ──

const PLACEMENTS: Placement[] = ['HOME_CAROUSEL', 'FESTIVAL', 'LOCAL_SPECIAL'];

interface PromoForm {
  title: string;
  titleKn: string;
  subtitle: string;
  image: string[];
  linkUrl: string;
  placement: Placement;
  sortOrder: string;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

function PromotionDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial: PromotionRow | null }) {
  const { t } = useTranslation('admin');
  const [save, { isLoading }] = useOpsSavePromotionMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, setError, formState } = useForm<PromoForm>();
  const err = formState.errors;
  useEffect(() => {
    if (!open) return;
    const now = new Date();
    reset({
      title: initial?.title ?? '',
      titleKn: initial?.titleKn ?? '',
      subtitle: initial?.subtitle ?? '',
      image: initial?.imageUrl ? [initial.imageUrl] : [],
      linkUrl: initial?.linkUrl ?? '',
      placement: initial?.placement ?? 'HOME_CAROUSEL',
      sortOrder: String(initial?.sortOrder ?? 0),
      startsAt: isoToLocalInput(initial?.startsAt ?? now.toISOString()),
      endsAt: isoToLocalInput(initial?.endsAt ?? new Date(now.getTime() + 14 * 86_400_000).toISOString()),
      isActive: initial?.isActive ?? true,
    });
  }, [open, initial, reset]);

  const submit = handleSubmit(async (f) => {
    const startsAt = localInputToIso(f.startsAt);
    const endsAt = localInputToIso(f.endsAt);
    let bad = false;
    if (f.title.trim().length < 3) {
      setError('title', { message: t('marketing.titleShort') });
      bad = true;
    }
    if (f.linkUrl && !/^\/[^\s]*$/.test(f.linkUrl.trim())) {
      setError('linkUrl', { message: t('marketing.linkHint') });
      bad = true;
    }
    if (!startsAt) {
      setError('startsAt', { message: t('ops.required') });
      bad = true;
    }
    if (!endsAt || (startsAt && endsAt <= startsAt)) {
      setError('endsAt', { message: t('marketing.endAfterStart') });
      bad = true;
    }
    if (bad) return;
    const body = {
      title: f.title.trim(),
      titleKn: f.titleKn.trim() || null,
      subtitle: f.subtitle.trim() || null,
      imageUrl: f.image[0] ?? null,
      linkUrl: f.linkUrl.trim() || null,
      placement: f.placement,
      sortOrder: Math.max(0, Number(f.sortOrder) || 0),
      startsAt: startsAt!,
      endsAt: endsAt!,
      isActive: f.isActive,
    };
    const ok = await run(() => save({ id: initial?.id, body }).unwrap(), t('common.saved'));
    if (ok) onClose();
  });

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial ? t('marketing.editPromotion') : t('marketing.addPromotion')}</DialogTitle>
      <DialogContent>
        <form id="promo-form" onSubmit={submit} noValidate className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label={t('marketing.title')} {...register('title')} error={!!err.title} helperText={err.title?.message} />
          <TextField label={t('marketing.titleKn')} {...register('titleKn')} />
          <TextField label={t('marketing.promoSubtitle')} {...register('subtitle')} className="sm:col-span-2" />
          <TextField label={t('marketing.link')} {...register('linkUrl')} error={!!err.linkUrl} helperText={err.linkUrl?.message ?? t('marketing.linkHint')} placeholder="/c/fruits" />
          <Controller
            control={control}
            name="placement"
            render={({ field }) => (
              <TextField select label={t('marketing.placement')} {...field}>
                {PLACEMENTS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {t(`marketing.placements.${p}`)}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <TextField label={t('marketing.startsAt')} type="datetime-local" {...register('startsAt')} error={!!err.startsAt} helperText={err.startsAt?.message} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label={t('marketing.endsAt')} type="datetime-local" {...register('endsAt')} error={!!err.endsAt} helperText={err.endsAt?.message} slotProps={{ inputLabel: { shrink: true } }} />
          <TextField label={t('catalogue.sortOrder')} type="number" {...register('sortOrder')} />
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('common.active')} />}
          />
          <Box className="sm:col-span-2">
            <Controller control={control} name="image" render={({ field }) => <ImageUploader value={field.value ?? []} onChange={field.onChange} folder="products" label={t('marketing.banner')} />} />
          </Box>
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="promo-form" variant="contained" disabled={isLoading}>
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export function PromotionsTab({ lp }: { lp: ListParams }) {
  const { t } = useTranslation('admin');
  const { data, isFetching, error, refetch } = useOpsPromotionsQuery(lp.query(['q', 'placement']));
  const [del, d] = useOpsDeletePromotionMutation();
  const run = useRun();
  const [editing, setEditing] = useState<PromotionRow | null | 'new'>(null);
  const [deleting, setDeleting] = useState<PromotionRow | null>(null);
  const columns: Column<PromotionRow>[] = [
    {
      key: 'title',
      header: t('marketing.title'),
      render: (p) => (
        <Box className="flex items-center gap-2">
          {p.imageUrl && <Box component="img" src={p.imageUrl} alt="" loading="lazy" sx={{ width: 64, height: 36, objectFit: 'cover', borderRadius: 1, display: { xs: 'none', sm: 'block' } }} />}
          <Box>
            <strong>{p.title}</strong>
            {p.titleKn && (
              <Typography variant="caption" display="block" color="text.secondary">
                {p.titleKn}
              </Typography>
            )}
          </Box>
        </Box>
      ),
    },
    { key: 'placement', header: t('marketing.placement'), render: (p) => t(`marketing.placements.${p.placement}`) },
    { key: 'order', header: t('catalogue.sortOrder'), render: (p) => p.sortOrder, align: 'right', hideOnMobile: true },
    { key: 'dates', header: t('marketing.period'), render: (p) => `${fmtDateTime(p.startsAt)} – ${fmtDateTime(p.endsAt)}`, hideOnMobile: true },
    { key: 'state', header: t('common.status'), render: (p) => <StateChip state={p.state} active={p.isActive} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (p) => (
        <Box className="flex justify-end">
          <IconButton size="small" onClick={() => setEditing(p)} aria-label={t('common.edit')}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" color="error" onClick={() => setDeleting(p)} aria-label={t('common.delete')}>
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
        rowKey={(p) => p.id}
        loading={isFetching}
        error={error}
        onRetry={refetch}
        meta={data?.meta}
        onPageChange={lp.setPage}
        emptyTitle={t('marketing.noPromotions')}
        toolbar={
          <>
            <SearchBox value={lp.get('q')} onChange={(q) => lp.set({ q })} />
            <SelectFilter label={t('marketing.placement')} value={lp.get('placement')} onChange={(placement) => lp.set({ placement })} options={PLACEMENTS.map((p) => ({ value: p, label: t(`marketing.placements.${p}`) }))} />
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditing('new')}>
              {t('marketing.addPromotion')}
            </Button>
          </>
        }
      />
      <PromotionDialog open={!!editing} onClose={() => setEditing(null)} initial={editing === 'new' ? null : editing} />
      <ConfirmationDialog
        open={!!deleting}
        title={t('marketing.deletePromotion', { title: deleting?.title ?? '' })}
        body={t('marketing.deletePromotionBody')}
        confirmLabel={t('common.delete')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={d.isLoading}
        onConfirm={(reason) => deleting && void run(() => del({ id: deleting.id, reason: reason! }).unwrap(), t('marketing.deleted')).then((ok) => ok && setDeleting(null))}
        onClose={() => setDeleting(null)}
      />
    </>
  );
}
