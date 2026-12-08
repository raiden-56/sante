import { useEffect, type ReactNode } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Card, CardContent, Switch, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { shopSettingsSchema } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useRetailerShopQuery, useRetailerUpdateShopMutation } from '../api';
import { useCurrentShop } from '../hooks/useCurrentShop';

type Form = z.input<typeof shopSettingsSchema>;

export function SettingsPage() {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const { shopId } = useCurrentShop();
  const { data: shop, isLoading, error, refetch } = useRetailerShopQuery(shopId);
  const [update, updateState] = useRetailerUpdateShopMutation();
  const { control, handleSubmit, reset, formState } = useForm<Form>({ resolver: zodResolver(shopSettingsSchema) });

  useEffect(() => {
    if (shop) reset({ openingTime: shop.openingTime, closingTime: shop.closingTime, avgPrepMinutes: shop.avgPrepMinutes, serviceRadiusKm: shop.serviceRadiusKm, description: shop.description ?? '' });
  }, [shop, reset]);

  const toggleOpen = async (isOpen: boolean) => {
    try {
      await update({ shopId, body: { isOpen } }).unwrap();
      toast(isOpen ? t('settings.nowOpen') : t('settings.nowClosed'), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const onSubmit = handleSubmit(async (v) => {
    try {
      await update({ shopId, body: v }).unwrap();
      toast(t('settings.saved'), 'success');
    } catch {
      /* inline */
    }
  });

  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !shop) return <ErrorState error={error} onRetry={() => void refetch()} />;

  const e = formState.errors;
  const approved = shop.status === 'APPROVED';
  const num = (v: string) => (v === '' ? NaN : Number(v));

  return (
    <Box>
      <PageHeader title={t('settings.title')} subtitle={shop.name} />
      <Card sx={{ mb: 3, borderColor: shop.isOpen ? 'success.main' : 'divider', borderWidth: 2 }}>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h3" component="p" color={shop.isOpen ? 'success.main' : 'text.primary'}>
              {shop.isOpen ? t('settings.openOn') : t('settings.openOff')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {approved ? t('settings.openHint', { from: shop.openingTime, to: shop.closingTime }) : t('settings.notApproved')}
            </Typography>
          </Box>
          <Switch
            checked={shop.isOpen}
            onChange={(ev) => void toggleOpen(ev.target.checked)}
            disabled={updateState.isLoading || (!approved && !shop.isOpen)}
            slotProps={{ input: { 'aria-label': t('settings.openTitle') } }}
            sx={{ transform: 'scale(1.5)', mr: 2 }}
          />
        </CardContent>
      </Card>

      <Box className="grid gap-3 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardContent component="form" noValidate onSubmit={(ev) => { ev.preventDefault(); void onSubmit(); }} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h4">{t('settings.hours')}</Typography>
            <Box className="grid grid-cols-2 gap-3">
              <Controller name="openingTime" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} type="time" label={t('settings.opening')} error={!!e.openingTime} helperText={e.openingTime?.message} slotProps={{ inputLabel: { shrink: true } }} />} />
              <Controller name="closingTime" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} type="time" label={t('settings.closing')} error={!!e.closingTime} helperText={e.closingTime?.message} slotProps={{ inputLabel: { shrink: true } }} />} />
              <Controller
                name="avgPrepMinutes"
                control={control}
                render={({ field }) => (
                  <TextField {...field} value={Number.isFinite(field.value) ? field.value : ''} onChange={(ev) => field.onChange(num(ev.target.value))} type="number" label={t('settings.prep')} error={!!e.avgPrepMinutes} helperText={e.avgPrepMinutes ? t('settings.prepInvalid') : ' '} slotProps={{ htmlInput: { min: 1, max: 120 } }} />
                )}
              />
              <Controller
                name="serviceRadiusKm"
                control={control}
                render={({ field }) => (
                  <TextField {...field} value={Number.isFinite(field.value) ? field.value : ''} onChange={(ev) => field.onChange(num(ev.target.value))} type="number" label={t('settings.radius')} error={!!e.serviceRadiusKm} helperText={e.serviceRadiusKm ? t('settings.radiusInvalid') : ' '} slotProps={{ htmlInput: { min: 0.5, max: 15, step: 0.5 } }} />
                )}
              />
            </Box>
            <Controller name="description" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} multiline minRows={3} label={t('settings.description')} error={!!e.description} helperText={e.description?.message ?? ' '} slotProps={{ htmlInput: { maxLength: 500 } }} />} />
            {updateState.error && <Alert severity="error">{errorMessage(updateState.error)}</Alert>}
            <Button type="submit" variant="contained" disabled={updateState.isLoading || !formState.isDirty} sx={{ alignSelf: 'flex-start' }}>
              {updateState.isLoading ? t('common.saving') : t('common.save')}
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="h4">{t('settings.shopInfo')}</Typography>
            <Info label={t('settings.status')} value={<StatusChip status={shop.status} />} />
            {shop.rejectionReason && <Alert severity="error">{shop.rejectionReason}</Alert>}
            <Info label={t('settings.code')} value={shop.code} />
            <Info label={t('settings.zone')} value={shop.zone?.name ?? '—'} />
            <Info label={t('settings.address')} value={`${shop.addressLine}, ${shop.pincode}`} />
            <Info label={t('settings.phone')} value={shop.phone} />
            {shop.commissionBps != null && <Info label={t('settings.commission')} value={`${shop.commissionBps / 100}%`} />}
            <Typography variant="h5" sx={{ mt: 1 }}>
              {t('settings.bank')}
            </Typography>
            <Info label={t('settings.bankHolder')} value={shop.bank.holder ?? '—'} />
            <Info label={t('settings.account')} value={shop.bank.accountMasked || '—'} />
            <Info label={t('settings.ifsc')} value={shop.bank.ifsc ?? '—'} />
            {shop.bank.gstin && <Info label={t('settings.gstin')} value={shop.bank.gstin} />}
            <Typography variant="caption" color="text.secondary">
              {t('settings.bankNote')}
            </Typography>
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
}

function Info({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Box className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Box sx={{ fontSize: 14, textAlign: 'right', wordBreak: 'break-word' }}>{value}</Box>
    </Box>
  );
}
