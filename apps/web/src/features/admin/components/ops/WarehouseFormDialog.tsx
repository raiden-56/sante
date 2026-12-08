import { useEffect } from 'react';
import { Controller, useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Switch, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { warehouseSchema } from '@santhe/shared';
import { fieldErrors } from '@/shared/api/baseApi';
import { useOpsCreateWarehouseMutation, useOpsUpdateWarehouseMutation, useOpsZonesQuery, type WarehouseRow } from '../../api/opsApi';
import { useRun } from './ui';

type Form = z.infer<typeof warehouseSchema>;

const EMPTY: Form = {
  code: '',
  name: '',
  addressLine: '',
  pincode: '',
  lat: 15.431,
  lng: 75.635,
  zoneId: null,
  serviceRadiusKm: 5,
  openingTime: '06:00',
  closingTime: '23:00',
  maxOrdersPerHour: 60,
  avgPickMinutes: 6,
  isActive: true,
};

/** Create / edit a warehouse (dark store). */
export function WarehouseFormDialog({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: Partial<WarehouseRow> & { id: string } }) {
  const { t } = useTranslation('admin');
  const { data: zones } = useOpsZonesQuery(undefined, { skip: !open });
  const [create, c] = useOpsCreateWarehouseMutation();
  const [update, u] = useOpsUpdateWarehouseMutation();
  const run = useRun();
  const { control, handleSubmit, reset, register, setError, formState } = useForm<Form>({
    resolver: zodResolver(warehouseSchema) as unknown as Resolver<Form>,
    defaultValues: EMPTY,
  });

  useEffect(() => {
    if (!open) return;
    reset(
      initial
        ? {
            code: initial.code ?? '',
            name: initial.name ?? '',
            addressLine: initial.addressLine ?? '',
            pincode: initial.pincode ?? '',
            lat: initial.lat ?? EMPTY.lat,
            lng: initial.lng ?? EMPTY.lng,
            zoneId: initial.zoneId ?? null,
            serviceRadiusKm: initial.serviceRadiusKm ?? 5,
            openingTime: initial.openingTime ?? '06:00',
            closingTime: initial.closingTime ?? '23:00',
            maxOrdersPerHour: initial.maxOrdersPerHour ?? 60,
            avgPickMinutes: initial.avgPickMinutes ?? 6,
            isActive: initial.isActive ?? true,
          }
        : EMPTY,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when the dialog opens or the record changes
  }, [open, initial?.id, reset]);

  const busy = c.isLoading || u.isLoading;
  const err = formState.errors;
  const num = { valueAsNumber: true } as const;

  const submit = handleSubmit(async (values) => {
    const ok = await run(async () => {
      try {
        if (initial?.id) await update({ id: initial.id, body: values }).unwrap();
        else await create(values).unwrap();
      } catch (e) {
        for (const [k, msgs] of Object.entries(fieldErrors(e))) setError(k as keyof Form, { message: msgs[0] });
        throw e;
      }
    }, t('common.saved'));
    if (ok) onClose();
  });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial?.id ? t('warehouses.editTitle') : t('warehouses.createTitle')}</DialogTitle>
      <DialogContent>
        <form id="warehouse-form" onSubmit={submit} noValidate className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label={t('warehouses.code')} {...register('code')} error={!!err.code} helperText={err.code?.message ?? 'WH-GDG-02'} />
          <TextField label={t('warehouses.name')} {...register('name')} error={!!err.name} helperText={err.name?.message} />
          <TextField label={t('warehouses.address')} {...register('addressLine')} error={!!err.addressLine} helperText={err.addressLine?.message} className="sm:col-span-2" />
          <TextField label={t('warehouses.pincode')} {...register('pincode')} inputMode="numeric" error={!!err.pincode} helperText={err.pincode?.message} />
          <Controller
            control={control}
            name="zoneId"
            render={({ field }) => (
              <TextField select label={t('warehouses.zone')} value={field.value ?? ''} onChange={(e) => field.onChange(e.target.value || null)}>
                <MenuItem value="">{t('common.none')}</MenuItem>
                {(zones ?? []).map((z) => (
                  <MenuItem key={z.id} value={z.id}>
                    {z.locationName} · {z.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <TextField label={t('warehouses.lat')} type="number" slotProps={{ htmlInput: { step: 'any' } }} {...register('lat', num)} error={!!err.lat} helperText={err.lat?.message} />
          <TextField label={t('warehouses.lng')} type="number" slotProps={{ htmlInput: { step: 'any' } }} {...register('lng', num)} error={!!err.lng} helperText={err.lng?.message} />
          <TextField label={t('warehouses.radius')} type="number" slotProps={{ htmlInput: { step: 0.5 } }} {...register('serviceRadiusKm', num)} error={!!err.serviceRadiusKm} helperText={err.serviceRadiusKm?.message} />
          <TextField label={t('warehouses.capacity')} type="number" {...register('maxOrdersPerHour', num)} error={!!err.maxOrdersPerHour} helperText={err.maxOrdersPerHour?.message} />
          <TextField label={t('warehouses.opening')} type="time" {...register('openingTime')} error={!!err.openingTime} helperText={err.openingTime?.message} />
          <TextField label={t('warehouses.closing')} type="time" {...register('closingTime')} error={!!err.closingTime} helperText={err.closingTime?.message} />
          <TextField label={t('warehouses.pickMinutes')} type="number" {...register('avgPickMinutes', num)} error={!!err.avgPickMinutes} helperText={err.avgPickMinutes?.message} />
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('common.active')} />}
          />
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="warehouse-form" variant="contained" disabled={busy}>
          {busy ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
