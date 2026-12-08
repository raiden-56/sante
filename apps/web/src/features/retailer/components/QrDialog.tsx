import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormHelperText, MenuItem, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { QR_PROVIDERS, merchantQrSchema } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { useToast } from '@/shared/components/Toast';
import { useRetailerCreateQrMutation } from '../api';

type Form = z.input<typeof merchantQrSchema>;

/** Upload a merchant UPI QR. It stays "pending admin verification" until SANTHE confirms ownership. */
export function QrDialog({ shopId, open, onClose }: { shopId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const [create, { isLoading, error, reset: resetMutation }] = useRetailerCreateQrMutation();
  const { control, handleSubmit, reset, formState } = useForm<Form>({
    resolver: zodResolver(merchantQrSchema),
    defaultValues: { provider: 'PHONEPE', merchantName: '', upiId: null, qrImageUrl: '' },
  });

  useEffect(() => {
    if (open) {
      resetMutation();
      reset({ provider: 'PHONEPE', merchantName: '', upiId: null, qrImageUrl: '' });
    }
  }, [open, reset, resetMutation]);

  const e = formState.errors;
  const onSubmit = handleSubmit(async (v) => {
    try {
      await create({ shopId, body: { provider: v.provider, merchantName: v.merchantName, upiId: v.upiId || null, qrImageUrl: v.qrImageUrl, ownershipDeclaration: true } }).unwrap();
      toast(t('qr.submitted'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  });

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('qr.add')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        <Controller
          name="provider"
          control={control}
          render={({ field }) => (
            <TextField {...field} select label={t('qr.provider')}>
              {QR_PROVIDERS.map((p) => (
                <MenuItem key={p} value={p}>
                  {t(`providers.${p}`)}
                </MenuItem>
              ))}
            </TextField>
          )}
        />
        <Controller name="merchantName" control={control} render={({ field }) => <TextField {...field} label={t('qr.merchantName')} error={!!e.merchantName} helperText={e.merchantName ? t('qr.merchantNameRequired') : t('qr.merchantNameHint')} />} />
        <Controller
          name="upiId"
          control={control}
          render={({ field }) => (
            <TextField {...field} value={field.value ?? ''} onChange={(ev) => field.onChange(ev.target.value.trim() || null)} label={t('qr.upiId')} error={!!e.upiId} helperText={e.upiId ? t('qr.upiInvalid') : t('qr.upiHint')} placeholder="shopname@okaxis" />
          )}
        />
        <Box>
          <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
            {t('qr.image')}
          </Typography>
          <Controller
            name="qrImageUrl"
            control={control}
            render={({ field }) => (
              <ImageUploader value={field.value ? [field.value] : []} onChange={(urls) => field.onChange(urls[0] ?? '')} folder="qr" max={1} label={t('qr.upload')} error={!!e.qrImageUrl} helperText={e.qrImageUrl ? t('qr.imageRequired') : undefined} />
            )}
          />
        </Box>
        <Controller
          name="ownershipDeclaration"
          control={control}
          render={({ field }) => (
            <Box>
              <FormControlLabel
                control={<Checkbox checked={field.value === true} onChange={(ev) => field.onChange(ev.target.checked ? true : undefined)} />}
                label={<Typography variant="body2">{t('qr.declaration')}</Typography>}
                sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.5 } }}
              />
              {e.ownershipDeclaration && <FormHelperText error>{t('qr.declarationRequired')}</FormHelperText>}
            </Box>
          )}
        />
        <Alert severity="info" variant="outlined">
          {t('qr.pendingNote')}
        </Alert>
        {error && <Alert severity="error">{errorMessage(error)}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={() => void onSubmit()} disabled={isLoading}>
          {isLoading ? t('common.saving') : t('qr.submit')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
