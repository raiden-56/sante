import { useEffect, useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  InputAdornment,
  Radio,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import AddLocationAltOutlinedIcon from '@mui/icons-material/AddLocationAltOutlined';
import { useTranslation } from 'react-i18next';
import { addressSchema, type AddressInput } from '@santhe/shared';
import { useAppSelector } from '@/app/store';
import {
  useAddressesQuery,
  useCreateAddressMutation,
  useLazyPincodeLookupQuery,
  useUpdateAddressMutation,
  type SavedAddress,
} from '@/shared/api/addressApi';
import { errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { useToast } from './Toast';
import { EmptyState, ErrorState, LoadingSkeleton } from './Feedback';
import { MapPicker, type LatLngValue } from './MapPicker';

type FormValues = z.input<typeof addressSchema>;

export interface AddressFormDialogProps {
  open: boolean;
  onClose: () => void;
  /** Existing address to edit; omit to add a new one. */
  initial?: SavedAddress | null;
  /** Called with the saved address (includes `serviceable`). */
  onSaved?: (address: SavedAddress) => void;
}

/** Add / edit an address with a map pin (Leaflet + OSM), "use my location" and PIN-code lookup. */
export function AddressFormDialog({ open, onClose, initial, onSaved }: AddressFormDialogProps) {
  const { t } = useTranslation('customer');
  const toast = useToast();
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const user = useAppSelector((s) => s.auth.user);
  const [create, createState] = useCreateAddressMutation();
  const [update, updateState] = useUpdateAddressMutation();
  const [lookup, lookupState] = useLazyPincodeLookupQuery();
  const [serverError, setServerError] = useState<string | null>(null);

  const defaults: FormValues = initial
    ? {
        label: initial.label,
        contactName: initial.contactName,
        contactPhone: initial.contactPhone.replace(/^\+91/, ''),
        line1: initial.line1,
        line2: initial.line2 ?? '',
        landmark: initial.landmark ?? '',
        pincode: initial.pincode,
        city: initial.city,
        lat: initial.lat,
        lng: initial.lng,
        isDefault: initial.isDefault,
      }
    : {
        label: 'Home',
        contactName: user?.fullName ?? '',
        contactPhone: (user?.phone ?? '').replace(/^\+91/, ''),
        line1: '',
        line2: '',
        landmark: '',
        pincode: '',
        city: '',
        lat: Number.NaN,
        lng: Number.NaN,
        isDefault: false,
      };

  const { control, register, handleSubmit, setValue, watch, reset, setError, formState } = useForm<FormValues>({
    resolver: zodResolver(addressSchema),
    defaultValues: defaults,
  });

  useEffect(() => {
    if (open) {
      reset(defaults);
      setServerError(null);
    }
  }, [open, initial?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const lat = watch('lat');
  const lng = watch('lng');
  const pin: LatLngValue | null = Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat as number, lng: lng as number } : null;
  const label = watch('label');
  const pincodeValue = watch('pincode');

  const setPin = (v: LatLngValue) => {
    setValue('lat', v.lat, { shouldValidate: true });
    setValue('lng', v.lng, { shouldValidate: true });
  };

  const findPincode = async () => {
    const res = await lookup(pincodeValue).unwrap().catch(() => null);
    if (!res) {
      setError('pincode', { message: t('location.pincodeNotFound') });
      return;
    }
    setValue('city', res.location.name, { shouldValidate: true });
    if (!pin) setPin({ lat: res.centerLat, lng: res.centerLng });
  };

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    const body = addressSchema.parse(values) as AddressInput;
    try {
      const saved = initial ? await update({ id: initial.id, body }).unwrap() : await create(body).unwrap();
      toast(t('addresses.saved'), 'success');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      const fe = fieldErrors(err);
      for (const [k, msgs] of Object.entries(fe)) setError(k as keyof FormValues, { message: msgs[0] });
      setServerError(errorMessage(err));
    }
  });

  const busy = createState.isLoading || updateState.isLoading;
  const err = formState.errors;
  const labelChoice = ['Home', 'Work'].includes(label) ? label : 'Other';

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullScreen={fullScreen} fullWidth maxWidth="sm" aria-labelledby="address-dialog-title">
      <DialogTitle id="address-dialog-title">{initial ? t('addresses.edit') : t('addresses.add')}</DialogTitle>
      <DialogContent dividers>
        <Box component="form" id="address-form" onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
          <Box>
            <Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
              {t('addresses.form.pin')}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              {t('addresses.form.mapHint')}
            </Typography>
            <MapPicker value={pin} onChange={setPin} height={fullScreen ? 220 : 260} />
            {(err.lat || err.lng) && (
              <Typography variant="caption" color="error">
                {t('addresses.form.pinRequired')}
              </Typography>
            )}
          </Box>

          <Box>
            <Typography variant="body2" fontWeight={600} sx={{ mb: 0.5 }}>
              {t('addresses.form.label')}
            </Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={labelChoice}
              onChange={(_, v: string | null) => v && setValue('label', v === 'Other' ? '' : v, { shouldValidate: v !== 'Other' })}
            >
              <ToggleButton value="Home">{t('addresses.form.home')}</ToggleButton>
              <ToggleButton value="Work">{t('addresses.form.work')}</ToggleButton>
              <ToggleButton value="Other">{t('addresses.form.other')}</ToggleButton>
            </ToggleButtonGroup>
            {labelChoice === 'Other' && (
              <TextField {...register('label')} label={t('addresses.form.label')} sx={{ mt: 1 }} error={!!err.label} helperText={err.label?.message} size="small" />
            )}
          </Box>

          <TextField {...register('line1')} label={t('addresses.form.line1')} error={!!err.line1} helperText={err.line1?.message} autoComplete="address-line1" required />
          <TextField {...register('line2')} label={t('addresses.form.line2')} error={!!err.line2} helperText={err.line2?.message} autoComplete="address-line2" />
          <TextField {...register('landmark')} label={t('addresses.form.landmark')} error={!!err.landmark} helperText={err.landmark?.message} />
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField
              {...register('pincode')}
              label={t('addresses.form.pincode')}
              error={!!err.pincode}
              helperText={err.pincode?.message}
              required
              slotProps={{
                htmlInput: { inputMode: 'numeric', maxLength: 6, autoComplete: 'postal-code' },
                input: {
                  endAdornment: (
                    <InputAdornment position="end">
                      <Button size="small" onClick={() => void findPincode()} disabled={!/^5\d{5}$/.test(pincodeValue ?? '') || lookupState.isFetching}>
                        {t('addresses.form.findPincode')}
                      </Button>
                    </InputAdornment>
                  ),
                },
              }}
            />
            <TextField {...register('city')} label={t('addresses.form.city')} error={!!err.city} helperText={err.city?.message} required autoComplete="address-level2" />
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <TextField {...register('contactName')} label={t('addresses.form.contactName')} error={!!err.contactName} helperText={err.contactName?.message} required autoComplete="name" />
            <TextField
              {...register('contactPhone')}
              label={t('addresses.form.contactPhone')}
              error={!!err.contactPhone}
              helperText={err.contactPhone?.message}
              required
              slotProps={{ htmlInput: { inputMode: 'tel', autoComplete: 'tel-national' }, input: { startAdornment: <InputAdornment position="start">+91</InputAdornment> } }}
            />
          </Stack>
          <Controller
            name="isDefault"
            control={control}
            render={({ field }) => (
              <FormControlLabel control={<Checkbox checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('addresses.form.setDefault')} />
            )}
          />
          {serverError && <Alert severity="error">{serverError}</Alert>}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>
          {t('actions.cancel', { ns: 'common' })}
        </Button>
        <Button type="submit" form="address-form" variant="contained" disabled={busy}>
          {t('addresses.form.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export interface AddressSelectorProps {
  /** Currently selected address id. */
  selectedId: string | null;
  /** Called when the customer picks (or just added) an address. */
  onSelect: (address: SavedAddress) => void;
  /** Show "Add address". Default true. */
  allowAdd?: boolean;
}

/** Radio list of the signed-in customer's saved addresses with serviceability, plus add-new. */
export function AddressSelector({ selectedId, onSelect, allowAdd = true }: AddressSelectorProps) {
  const { t } = useTranslation('customer');
  const { data, isLoading, error, refetch } = useAddressesQuery();
  const [adding, setAdding] = useState(false);

  // Pre-select the default address once loaded.
  useEffect(() => {
    if (!selectedId && data?.length) {
      const preferred = data.find((a) => a.isDefault && a.serviceable) ?? data.find((a) => a.serviceable);
      if (preferred) onSelect(preferred);
    }
  }, [data, selectedId, onSelect]);

  if (isLoading) return <LoadingSkeleton count={2} />;
  if (error) return <ErrorState error={error} onRetry={refetch} />;

  return (
    <Box className="flex flex-col gap-2" role="radiogroup" aria-label={t('checkout.address')}>
      {!data?.length && <EmptyState title={t('addresses.empty')} body={t('addresses.emptyBody')} icon={<AddLocationAltOutlinedIcon fontSize="inherit" />} />}
      {data?.map((a) => {
        const checked = a.id === selectedId;
        return (
          <Card key={a.id} sx={{ borderColor: checked ? 'primary.main' : undefined, borderWidth: checked ? 2 : 1, opacity: a.serviceable ? 1 : 0.7 }}>
            <CardActionArea onClick={() => a.serviceable && onSelect(a)} disabled={!a.serviceable} role="radio" aria-checked={checked} sx={{ p: 1.5 }}>
              <Box className="flex items-start gap-1.5">
                <Radio checked={checked} tabIndex={-1} size="small" sx={{ p: 0.5 }} disabled={!a.serviceable} />
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Box className="flex flex-wrap items-center gap-1">
                    <Typography fontWeight={700}>{a.label}</Typography>
                    {a.isDefault && <Chip size="small" label={t('addresses.default')} />}
                    {!a.serviceable && <Chip size="small" color="warning" variant="outlined" label={t('addresses.notServiceable')} />}
                  </Box>
                  <Typography variant="body2" color="text.secondary">
                    {[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {a.city} {a.pincode} · {a.contactName}, {a.contactPhone}
                  </Typography>
                </Box>
              </Box>
            </CardActionArea>
          </Card>
        );
      })}
      {allowAdd && (
        <Button variant="outlined" startIcon={<AddLocationAltOutlinedIcon />} onClick={() => setAdding(true)} sx={{ alignSelf: 'flex-start' }}>
          {t('addresses.add')}
        </Button>
      )}
      <AddressFormDialog
        open={adding}
        onClose={() => setAdding(false)}
        onSaved={(a) => {
          if (a.serviceable) onSelect(a);
        }}
      />
    </Box>
  );
}
