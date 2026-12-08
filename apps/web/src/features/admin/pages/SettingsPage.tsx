import { useEffect, type ReactNode } from 'react';
import { Controller, useForm, type DefaultValues, type FieldValues, type UseFormReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControl,
  FormControlLabel,
  FormGroup,
  FormHelperText,
  FormLabel,
  InputAdornment,
  MenuItem,
  Radio,
  RadioGroup,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { allocationRulesSchema, indianPhone } from '@santhe/shared';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { useCoreSettingsQuery, useCoreUpdateSettingMutation, type SettingRow } from '../api/coreApi';
import { fmtDateTime, formatINR } from '../utils/format';

/** Form schemas in display units (₹, km, minutes); converted to the API shape (paise) on save. */
const pricingForm = z.object({ pricesIncludeTax: z.boolean(), includedKm: z.number({ invalid_type_error: 'Enter a number' }).min(0).max(20) });
const reservationForm = z.object({ policy: z.enum(['ON_PLACE', 'ON_ACCEPT']) });
const cancellationForm = z.object({
  customerCancellableStatuses: z
    .array(z.enum(['PLACED', 'ACCEPTED', 'PREPARING']))
    .refine((v) => v.includes('PLACED'), 'Placed orders must stay cancellable'),
  autoRejectAfterMinutes: z.number({ invalid_type_error: 'Enter a number' }).int().min(2).max(240),
});
const earningsForm = z.object({
  baseRupees: z.number({ invalid_type_error: 'Enter an amount' }).min(0).max(1000),
  perKmRupees: z.number({ invalid_type_error: 'Enter an amount' }).min(0).max(100),
  includedKm: z.number({ invalid_type_error: 'Enter a number' }).min(0).max(20),
});
const codForm = z.object({ enabled: z.boolean(), maxOrderRupees: z.number({ invalid_type_error: 'Enter an amount' }).min(100).max(100000) });
const generalForm = z.object({ supportPhone: indianPhone, supportEmail: z.string().trim().toLowerCase().email(), maintenanceMode: z.boolean() });

const rupees = (p: unknown) => Math.round(Number(p ?? 0)) / 100;
const toPaise = (r: number) => Math.round(r * 100);

/** Converts stored values ⇄ form values per key. Exported for tests. */
export const SETTING_FORMS = {
  pricing: { schema: pricingForm, toForm: (v: Record<string, unknown>) => ({ pricesIncludeTax: !!v.pricesIncludeTax, includedKm: Number(v.includedKm ?? 2) }), toValue: (f: z.infer<typeof pricingForm>) => f },
  'allocation.rules': {
    schema: allocationRulesSchema,
    toForm: (v: Record<string, unknown>) => v as z.infer<typeof allocationRulesSchema>,
    toValue: (f: z.infer<typeof allocationRulesSchema>) => f,
  },
  'inventory.reservation': { schema: reservationForm, toForm: (v: Record<string, unknown>) => ({ policy: (v.policy as 'ON_PLACE' | 'ON_ACCEPT') ?? 'ON_PLACE' }), toValue: (f: z.infer<typeof reservationForm>) => f },
  'orders.cancellation': {
    schema: cancellationForm,
    toForm: (v: Record<string, unknown>) => ({
      customerCancellableStatuses: ((v.customerCancellableStatuses as string[]) ?? ['PLACED']) as Array<'PLACED' | 'ACCEPTED' | 'PREPARING'>,
      autoRejectAfterMinutes: Number(v.autoRejectAfterMinutes ?? 10),
    }),
    toValue: (f: z.infer<typeof cancellationForm>) => f,
  },
  'delivery.earnings': {
    schema: earningsForm,
    toForm: (v: Record<string, unknown>) => ({ baseRupees: rupees(v.basePaise), perKmRupees: rupees(v.perKmPaise), includedKm: Number(v.includedKm ?? 2) }),
    toValue: (f: z.infer<typeof earningsForm>) => ({ basePaise: toPaise(f.baseRupees), perKmPaise: toPaise(f.perKmRupees), includedKm: f.includedKm }),
  },
  'payments.cod': {
    schema: codForm,
    toForm: (v: Record<string, unknown>) => ({ enabled: !!v.enabled, maxOrderRupees: rupees(v.maxOrderPaise) }),
    toValue: (f: z.infer<typeof codForm>) => ({ enabled: f.enabled, maxOrderPaise: toPaise(f.maxOrderRupees) }),
  },
  'app.general': {
    schema: generalForm,
    toForm: (v: Record<string, unknown>) => ({ supportPhone: String(v.supportPhone ?? ''), supportEmail: String(v.supportEmail ?? ''), maintenanceMode: !!v.maintenanceMode }),
    toValue: (f: z.infer<typeof generalForm>) => f,
  },
} as const;

type SettingKey = keyof typeof SETTING_FORMS;
const ORDER: SettingKey[] = ['allocation.rules', 'inventory.reservation', 'orders.cancellation', 'delivery.earnings', 'payments.cod', 'pricing', 'app.general'];

/** Shared card: RHF form, save/reset, server-side field errors, last-updated line. */
function SettingCard<F extends FieldValues>({
  row,
  schema,
  toForm,
  toValue,
  render,
}: {
  row: SettingRow;
  schema: z.ZodType<F, z.ZodTypeDef, unknown>;
  toForm: (v: Record<string, unknown>) => F;
  toValue: (f: F) => unknown;
  render: (form: UseFormReturn<F>) => ReactNode;
}) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [save, { isLoading }] = useCoreUpdateSettingMutation();
  const form = useForm<F>({ resolver: zodResolver(schema), defaultValues: toForm(row.value) as DefaultValues<F>, mode: 'onBlur' });
  useEffect(() => form.reset(toForm(row.value) as DefaultValues<F>), [row.value]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = form.handleSubmit(async (f) => {
    try {
      await save({ key: row.key, value: toValue(f) }).unwrap();
      toast(t('settings.saved', { name: t(`settings.keys.${row.key}.title`) }), 'success');
    } catch (e) {
      const fe = fieldErrors(e);
      if (Object.keys(fe).length) toast(Object.entries(fe).map(([k, v]) => `${k}: ${v.join(', ')}`).join('; '), 'error');
      else toast(errorMessage(e), 'error');
    }
  });

  return (
    <Card component="section" aria-labelledby={`setting-${row.key}`}>
      <CardContent>
        <Box className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <Typography id={`setting-${row.key}`} variant="h5" component="h2">
            {t(`settings.keys.${row.key}.title`)}
          </Typography>
          {row.isDefault && <Chip size="small" variant="outlined" label={t('settings.default')} />}
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t(`settings.keys.${row.key}.body`)}
        </Typography>
        <Box component="form" noValidate onSubmit={(e) => void submit(e)} className="flex flex-col gap-2">
          {render(form)}
          <Box className="mt-1 flex flex-wrap items-center gap-2">
            <Button type="submit" variant="contained" disabled={!form.formState.isDirty || isLoading}>
              {isLoading ? t('common.saving') : t('common.save')}
            </Button>
            {form.formState.isDirty && (
              <Button onClick={() => form.reset(toForm(row.value) as DefaultValues<F>)} disabled={isLoading}>
                {t('common.cancel')}
              </Button>
            )}
            <Button size="small" onClick={() => form.reset(toForm(row.defaultValue) as DefaultValues<F>, { keepDefaultValues: true })} disabled={isLoading}>
              {t('settings.useDefaults')}
            </Button>
          </Box>
          <Typography variant="caption" color="text.secondary">
            {row.updatedAt ? t('settings.lastUpdated', { at: fmtDateTime(row.updatedAt), by: row.updatedByName ?? '–' }) : t('settings.neverChanged')}
          </Typography>
        </Box>
      </CardContent>
    </Card>
  );
}

const num = { valueAsNumber: true } as const;

function SwitchField<F extends FieldValues>({ form, name, label }: { form: UseFormReturn<F>; name: never; label: string }) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={label} />}
    />
  );
}

function Setting({ row }: { row: SettingRow }) {
  const { t } = useTranslation('admin');
  const k = row.key as SettingKey;
  const err = (form: UseFormReturn<FieldValues>, name: string) => {
    const e = form.formState.errors[name];
    return { error: !!e, helperText: (e?.message as string | undefined) ?? ' ' };
  };

  switch (k) {
    case 'allocation.rules': {
      const c = SETTING_FORMS[k];
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => (
            <>
              <Controller
                control={f.control}
                name="strategy"
                render={({ field }) => (
                  <TextField select label={t('settings.strategy')} {...field} helperText={t(`settings.strategies.${field.value}`)}>
                    {(['WAREHOUSE_FIRST', 'NEAREST', 'FASTEST', 'RETAILER_FIRST'] as const).map((s) => (
                      <MenuItem key={s} value={s}>
                        {t(`settings.strategyName.${s}`)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
              <TextField type="number" label={t('settings.maxDistanceKm')} {...f.register('maxDistanceKm', num)} {...err(f as never, 'maxDistanceKm')} slotProps={{ input: { endAdornment: <InputAdornment position="end">km</InputAdornment> } }} />
              <TextField type="number" label={t('settings.reservationTimeout')} {...f.register('reservationTimeoutMinutes', num)} {...err(f as never, 'reservationTimeoutMinutes')} slotProps={{ input: { endAdornment: <InputAdornment position="end">min</InputAdornment> } }} />
              <SwitchField form={f} name={'autoAssignRiders' as never} label={t('settings.autoAssignRiders')} />
            </>
          )}
        />
      );
    }
    case 'inventory.reservation': {
      const c = SETTING_FORMS[k];
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => (
            <Controller
              control={f.control}
              name="policy"
              render={({ field }) => (
                <FormControl>
                  <FormLabel id="reservation-policy">{t('settings.policy')}</FormLabel>
                  <RadioGroup aria-labelledby="reservation-policy" {...field}>
                    <FormControlLabel value="ON_PLACE" control={<Radio />} label={t('settings.onPlace')} />
                    <FormControlLabel value="ON_ACCEPT" control={<Radio />} label={t('settings.onAccept')} />
                  </RadioGroup>
                </FormControl>
              )}
            />
          )}
        />
      );
    }
    case 'orders.cancellation': {
      const c = SETTING_FORMS[k];
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => (
            <>
              <Controller
                control={f.control}
                name="customerCancellableStatuses"
                render={({ field, fieldState }) => (
                  <FormControl error={!!fieldState.error}>
                    <FormLabel>{t('settings.cancellableFrom')}</FormLabel>
                    <FormGroup row>
                      {(['PLACED', 'ACCEPTED', 'PREPARING'] as const).map((s) => (
                        <FormControlLabel
                          key={s}
                          label={t(`status.${s}`, { ns: 'common' })}
                          control={
                            <Checkbox
                              checked={field.value.includes(s)}
                              onChange={(e) => field.onChange(e.target.checked ? [...field.value, s] : field.value.filter((x) => x !== s))}
                            />
                          }
                        />
                      ))}
                    </FormGroup>
                    <FormHelperText>{fieldState.error?.message ?? ' '}</FormHelperText>
                  </FormControl>
                )}
              />
              <TextField type="number" label={t('settings.autoReject')} {...f.register('autoRejectAfterMinutes', num)} {...err(f as never, 'autoRejectAfterMinutes')} slotProps={{ input: { endAdornment: <InputAdornment position="end">min</InputAdornment> } }} />
            </>
          )}
        />
      );
    }
    case 'delivery.earnings': {
      const c = SETTING_FORMS[k];
      const rupee = { input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { step: '0.5' } };
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => {
            const v = f.watch();
            const example = toPaise(Number(v.baseRupees) || 0) + Math.max(0, Math.ceil(5 - (Number(v.includedKm) || 0))) * toPaise(Number(v.perKmRupees) || 0);
            return (
              <>
                <TextField type="number" label={t('settings.basePay')} {...f.register('baseRupees', num)} {...err(f as never, 'baseRupees')} slotProps={rupee} />
                <TextField type="number" label={t('settings.perKm')} {...f.register('perKmRupees', num)} {...err(f as never, 'perKmRupees')} slotProps={rupee} />
                <TextField type="number" label={t('settings.includedKm')} {...f.register('includedKm', num)} {...err(f as never, 'includedKm')} slotProps={{ input: { endAdornment: <InputAdornment position="end">km</InputAdornment> } }} />
                <Alert severity="info" variant="outlined">
                  {t('settings.earningExample', { amount: formatINR(example) })}
                </Alert>
              </>
            );
          }}
        />
      );
    }
    case 'payments.cod': {
      const c = SETTING_FORMS[k];
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => (
            <>
              <SwitchField form={f} name={'enabled' as never} label={t('settings.codEnabled')} />
              <TextField
                type="number"
                label={t('settings.codMax')}
                {...f.register('maxOrderRupees', num)}
                {...err(f as never, 'maxOrderRupees')}
                slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
              />
            </>
          )}
        />
      );
    }
    case 'pricing': {
      const c = SETTING_FORMS[k];
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => (
            <>
              <SwitchField form={f} name={'pricesIncludeTax' as never} label={t('settings.pricesIncludeTax')} />
              <TextField type="number" label={t('settings.feeIncludedKm')} {...f.register('includedKm', num)} {...err(f as never, 'includedKm')} slotProps={{ input: { endAdornment: <InputAdornment position="end">km</InputAdornment> } }} />
            </>
          )}
        />
      );
    }
    case 'app.general': {
      const c = SETTING_FORMS[k];
      return (
        <SettingCard
          row={row}
          {...c}
          render={(f) => (
            <>
              <TextField label={t('settings.supportPhone')} inputMode="tel" {...f.register('supportPhone')} {...err(f as never, 'supportPhone')} />
              <TextField label={t('settings.supportEmail')} type="email" {...f.register('supportEmail')} {...err(f as never, 'supportEmail')} />
              <SwitchField form={f} name={'maintenanceMode' as never} label={t('settings.maintenance')} />
              {f.watch('maintenanceMode') && <Alert severity="warning">{t('settings.maintenanceWarning')}</Alert>}
            </>
          )}
        />
      );
    }
    default:
      return (
        <Card>
          <CardContent>
            <Typography variant="h5">{row.key}</Typography>
            <Typography variant="body2" component="pre" sx={{ whiteSpace: 'pre-wrap' }}>
              {JSON.stringify(row.value, null, 2)}
            </Typography>
          </CardContent>
        </Card>
      );
  }
}

export default function SettingsPage() {
  const { t } = useTranslation('admin');
  const { data, isLoading, error, refetch } = useCoreSettingsQuery();
  const rows = data ? [...data].sort((a, b) => ORDER.indexOf(a.key as SettingKey) - ORDER.indexOf(b.key as SettingKey)) : [];
  return (
    <Box>
      <PageHeader title={t('nav.settings')} subtitle={t('settings.subtitle')} />
      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isLoading ? (
        <LoadingSkeleton variant="list" count={5} />
      ) : !rows.length ? (
        <EmptyState title={t('settings.empty')} />
      ) : (
        <Box className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {rows.map((r) => (
            <Setting key={r.key} row={r} />
          ))}
        </Box>
      )}
    </Box>
  );
}
