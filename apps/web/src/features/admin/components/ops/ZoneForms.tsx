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
  InputAdornment,
  MenuItem,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { locationSchema, zoneSchema } from '@santhe/shared';
import { useOpsSaveLocationMutation, useOpsSaveZoneMutation, type LocationRow, type ZoneRow } from '../../api/opsApi';
import { useRun } from './ui';
import { paiseToRupeeString, parsePincodes, rupeesToPaiseOrNull } from './opsUtils';

const GADAG = { lat: 15.431, lng: 75.635 };

// ── Location (town) ──

interface LocationForm {
  name: string;
  nameKn: string;
  district: string;
  centerLat: string;
  centerLng: string;
  isActive: boolean;
}

export function LocationDialog({ open, onClose, initial, point }: { open: boolean; onClose: () => void; initial: LocationRow | null; point?: { lat: number; lng: number } | null }) {
  const { t } = useTranslation('admin');
  const [save, { isLoading }] = useOpsSaveLocationMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, setError, formState } = useForm<LocationForm>();
  const [pins, setPins] = useState<string[]>([]);
  const [pinText, setPinText] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const err = formState.errors;

  useEffect(() => {
    if (!open) return;
    const c = initial ? { lat: initial.centerLat, lng: initial.centerLng } : point ?? GADAG;
    reset({ name: initial?.name ?? '', nameKn: initial?.nameKn ?? '', district: initial?.district ?? 'Gadag', centerLat: String(c.lat), centerLng: String(c.lng), isActive: initial?.isActive ?? true });
    setPins(initial?.pincodes ?? []);
    setPinText('');
    setPinError(null);
  }, [open, initial, point, reset]);

  const addPins = () => {
    const { valid, invalid } = parsePincodes(pinText);
    setPins((p) => [...new Set([...p, ...valid])]);
    setPinText(invalid.join(' '));
    setPinError(invalid.length ? t('zones.badPincodes', { codes: invalid.join(', ') }) : null);
  };

  const submit = handleSubmit(async (f) => {
    const body = { name: f.name, nameKn: f.nameKn || null, district: f.district, centerLat: Number(f.centerLat), centerLng: Number(f.centerLng), isActive: f.isActive, pincodes: pins };
    const parsed = locationSchema.safeParse(body);
    if (!parsed.success) {
      for (const [k, msgs] of Object.entries(parsed.error.flatten().fieldErrors)) {
        if (k === 'pincodes') setPinError(msgs?.[0] ?? t('ops.invalid'));
        else setError(k as keyof LocationForm, { message: msgs?.[0] ?? t('ops.invalid') });
      }
      return;
    }
    const ok = await run(() => save({ id: initial?.id, body: parsed.data }).unwrap(), t('common.saved'));
    if (ok) onClose();
  });

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial ? t('zones.editLocation') : t('zones.addLocation')}</DialogTitle>
      <DialogContent>
        <form id="location-form" onSubmit={submit} noValidate className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label={t('zones.townName')} {...register('name')} error={!!err.name} helperText={err.name?.message} />
          <TextField label={t('zones.townNameKn')} {...register('nameKn')} />
          <TextField label={t('zones.district')} {...register('district')} error={!!err.district} helperText={err.district?.message} />
          <Controller
            control={control}
            name="isActive"
            render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('common.active')} />}
          />
          <TextField label={t('zones.centerLat')} inputMode="decimal" {...register('centerLat')} error={!!err.centerLat} helperText={err.centerLat?.message} />
          <TextField label={t('zones.centerLng')} inputMode="decimal" {...register('centerLng')} error={!!err.centerLng} helperText={err.centerLng?.message} />
          <Box className="sm:col-span-2">
            <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
              {t('zones.pincodes')}
            </Typography>
            <Box className="mb-2 flex flex-wrap gap-1">
              {pins.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  {t('zones.noPincodes')}
                </Typography>
              )}
              {pins.map((p) => (
                <Chip key={p} label={p} onDelete={() => setPins((x) => x.filter((y) => y !== p))} />
              ))}
            </Box>
            <Box className="flex gap-2">
              <TextField
                size="small"
                label={t('zones.addPincodes')}
                value={pinText}
                onChange={(e) => setPinText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addPins();
                  }
                }}
                error={!!pinError}
                helperText={pinError ?? t('zones.pincodeHint')}
                inputMode="numeric"
              />
              <Button onClick={addPins} disabled={!pinText.trim()} sx={{ alignSelf: 'flex-start', mt: 0.5 }}>
                {t('common.create')}
              </Button>
            </Box>
          </Box>
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="location-form" variant="contained" disabled={isLoading}>
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

// ── Zone ──

interface ZoneForm {
  locationId: string;
  name: string;
  centerLat: string;
  centerLng: string;
  radiusKm: string;
  isActive: boolean;
  baseDeliveryFee: string;
  perKmFee: string;
  freeDeliveryAbove: string;
  minOrder: string;
  handlingFee: string;
  baseEtaMinutes: string;
}

/** Converts the ₹-based zone form into the paise-based API body. Exported for tests. */
export function zoneFormToBody(f: ZoneForm) {
  return {
    locationId: f.locationId,
    name: f.name,
    centerLat: Number(f.centerLat),
    centerLng: Number(f.centerLng),
    radiusKm: Number(f.radiusKm),
    isActive: f.isActive,
    baseDeliveryFeePaise: rupeesToPaiseOrNull(f.baseDeliveryFee) ?? -1,
    perKmFeePaise: rupeesToPaiseOrNull(f.perKmFee) ?? -1,
    freeDeliveryAbovePaise: rupeesToPaiseOrNull(f.freeDeliveryAbove) ?? -1,
    minOrderPaise: rupeesToPaiseOrNull(f.minOrder) ?? -1,
    handlingFeePaise: rupeesToPaiseOrNull(f.handlingFee) ?? -1,
    baseEtaMinutes: Number(f.baseEtaMinutes),
  };
}

const PAISE_TO_FIELD: Record<string, keyof ZoneForm> = {
  baseDeliveryFeePaise: 'baseDeliveryFee',
  perKmFeePaise: 'perKmFee',
  freeDeliveryAbovePaise: 'freeDeliveryAbove',
  minOrderPaise: 'minOrder',
  handlingFeePaise: 'handlingFee',
};

export function ZoneDialog({
  open,
  onClose,
  initial,
  locations,
  point,
}: {
  open: boolean;
  onClose: () => void;
  initial: ZoneRow | null;
  locations: LocationRow[];
  point?: { lat: number; lng: number } | null;
}) {
  const { t } = useTranslation('admin');
  const [save, { isLoading }] = useOpsSaveZoneMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, setError, formState } = useForm<ZoneForm>();
  const err = formState.errors;

  useEffect(() => {
    if (!open) return;
    const c = initial ? { lat: initial.centerLat, lng: initial.centerLng } : point ?? GADAG;
    reset({
      locationId: initial?.locationId ?? locations[0]?.id ?? '',
      name: initial?.name ?? '',
      centerLat: String(c.lat),
      centerLng: String(c.lng),
      radiusKm: String(initial?.radiusKm ?? 4),
      isActive: initial?.isActive ?? true,
      baseDeliveryFee: paiseToRupeeString(initial?.baseDeliveryFeePaise ?? 2500),
      perKmFee: paiseToRupeeString(initial?.perKmFeePaise ?? 500),
      freeDeliveryAbove: paiseToRupeeString(initial?.freeDeliveryAbovePaise ?? 19900),
      minOrder: paiseToRupeeString(initial?.minOrderPaise ?? 9900),
      handlingFee: paiseToRupeeString(initial?.handlingFeePaise ?? 500),
      baseEtaMinutes: String(initial?.baseEtaMinutes ?? 15),
    });
  }, [open, initial, point, locations, reset]);

  const submit = handleSubmit(async (f) => {
    const parsed = zoneSchema.safeParse(zoneFormToBody(f));
    if (!parsed.success) {
      for (const [k, msgs] of Object.entries(parsed.error.flatten().fieldErrors)) setError(PAISE_TO_FIELD[k] ?? (k as keyof ZoneForm), { message: msgs?.[0] ?? t('ops.invalid') });
      return;
    }
    const ok = await run(() => save({ id: initial?.id, body: parsed.data }).unwrap(), t('common.saved'));
    if (ok) onClose();
  });

  const rupee = { input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } };
  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{initial ? t('zones.editZone') : t('zones.addZone')}</DialogTitle>
      <DialogContent>
        <form id="zone-form" onSubmit={submit} noValidate className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Controller
            control={control}
            name="locationId"
            render={({ field }) => (
              <TextField select label={t('zones.town')} {...field} error={!!err.locationId} helperText={err.locationId?.message}>
                {locations.map((l) => (
                  <MenuItem key={l.id} value={l.id}>
                    {l.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
          <TextField label={t('zones.zoneName')} {...register('name')} error={!!err.name} helperText={err.name?.message} />
          <TextField label={t('zones.centerLat')} inputMode="decimal" {...register('centerLat')} error={!!err.centerLat} helperText={err.centerLat?.message} />
          <TextField label={t('zones.centerLng')} inputMode="decimal" {...register('centerLng')} error={!!err.centerLng} helperText={err.centerLng?.message} />
          <TextField
            label={t('zones.radius')}
            inputMode="decimal"
            {...register('radiusKm')}
            error={!!err.radiusKm}
            helperText={err.radiusKm?.message}
            slotProps={{ input: { endAdornment: <InputAdornment position="end">km</InputAdornment> } }}
          />
          <TextField label={t('zones.eta')} inputMode="numeric" {...register('baseEtaMinutes')} error={!!err.baseEtaMinutes} helperText={err.baseEtaMinutes?.message ?? t('zones.etaHint')} />
          <TextField label={t('zones.baseFee')} inputMode="decimal" {...register('baseDeliveryFee')} error={!!err.baseDeliveryFee} helperText={err.baseDeliveryFee?.message} slotProps={rupee} />
          <TextField label={t('zones.perKmFee')} inputMode="decimal" {...register('perKmFee')} error={!!err.perKmFee} helperText={err.perKmFee?.message} slotProps={rupee} />
          <TextField label={t('zones.freeAbove')} inputMode="decimal" {...register('freeDeliveryAbove')} error={!!err.freeDeliveryAbove} helperText={err.freeDeliveryAbove?.message} slotProps={rupee} />
          <TextField label={t('zones.minOrder')} inputMode="decimal" {...register('minOrder')} error={!!err.minOrder} helperText={err.minOrder?.message} slotProps={rupee} />
          <TextField label={t('zones.handlingFee')} inputMode="decimal" {...register('handlingFee')} error={!!err.handlingFee} helperText={err.handlingFee?.message} slotProps={rupee} />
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
        <Button type="submit" form="zone-form" variant="contained" disabled={isLoading || locations.length === 0}>
          {isLoading ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
