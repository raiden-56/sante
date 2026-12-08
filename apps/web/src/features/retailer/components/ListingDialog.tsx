import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Switch, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR, listingSchema } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { useRetailerUpsertListingMutation } from '../api';
import { IntField, PercentField, RupeeField } from './MoneyFields';

export interface ListingTarget {
  variantId: string;
  productName: string;
  variantLabel: string;
  mrpPaise: number;
  pricePaise?: number;
  discountBps?: number;
  availableQty?: number;
  lowStockAt?: number;
  isListed?: boolean;
}

type Form = z.input<typeof listingSchema>;

/** Create a listing (from the catalogue) or edit price, discount, stock and visibility of an existing one. */
export function ListingDialog({ shopId, target, mode, onClose }: { shopId: string; target: ListingTarget | null; mode: 'create' | 'edit'; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const [save, { isLoading, error, reset: resetMutation }] = useRetailerUpsertListingMutation();
  const { control, handleSubmit, reset, watch, formState } = useForm<Form>({ resolver: zodResolver(listingSchema) });

  useEffect(() => {
    if (target) {
      resetMutation();
      reset({
        variantId: target.variantId,
        pricePaise: target.pricePaise ?? target.mrpPaise,
        discountBps: target.discountBps ?? 0,
        availableQty: target.availableQty ?? 0,
        lowStockAt: target.lowStockAt ?? 5,
        isListed: target.isListed ?? true,
      });
    }
  }, [target, reset, resetMutation]);

  const price = watch('pricePaise');
  const aboveMrp = !!target && Number.isFinite(price) && price > target.mrpPaise;
  const e = formState.errors;

  const onSubmit = handleSubmit(async (values) => {
    if (!target || aboveMrp) return;
    try {
      await save({
        shopId,
        body: {
          variantId: target.variantId,
          pricePaise: values.pricePaise,
          discountBps: values.discountBps ?? 0,
          availableQty: values.availableQty,
          lowStockAt: values.lowStockAt ?? 5,
          isListed: values.isListed ?? true,
        },
      }).unwrap();
      toast(mode === 'create' ? t('listing.added') : t('listing.saved'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  });

  return (
    <Dialog open={!!target} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{mode === 'create' ? t('listing.createTitle') : t('listing.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {target && (
          <Box>
            <Typography fontWeight={600}>{target.productName}</Typography>
            <Typography variant="body2" color="text.secondary">
              {target.variantLabel} · {t('listing.mrp', { amount: formatINR(target.mrpPaise) })}
            </Typography>
          </Box>
        )}
        <Box className="grid grid-cols-2 gap-3">
          <Controller
            name="pricePaise"
            control={control}
            render={({ field }) => (
              <RupeeField label={t('listing.price')} value={field.value} onChange={field.onChange} error={!!e.pricePaise || aboveMrp} helperText={aboveMrp ? t('listing.priceAboveMrp') : e.pricePaise ? t('listing.invalidPrice') : ' '} />
            )}
          />
          <Controller
            name="discountBps"
            control={control}
            render={({ field }) => <PercentField label={t('listing.discount')} value={field.value} onChange={field.onChange} error={!!e.discountBps} helperText={e.discountBps ? t('listing.invalidDiscount') : ' '} />}
          />
          <Controller
            name="availableQty"
            control={control}
            render={({ field }) => (
              <IntField
                label={mode === 'create' ? t('listing.openingStock') : t('listing.available')}
                value={field.value}
                onChange={field.onChange}
                error={!!e.availableQty}
                helperText={e.availableQty ? t('listing.invalidQty') : mode === 'edit' ? t('listing.availableHint') : ' '}
              />
            )}
          />
          <Controller
            name="lowStockAt"
            control={control}
            render={({ field }) => <IntField label={t('listing.lowStockAt')} value={field.value} onChange={field.onChange} error={!!e.lowStockAt} helperText={e.lowStockAt ? t('listing.invalidQty') : ' '} />}
          />
        </Box>
        <Controller
          name="isListed"
          control={control}
          render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(ev) => field.onChange(ev.target.checked)} />} label={t('listing.isListed')} />}
        />
        {error && <Alert severity="error">{errorMessage(error)}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={() => void onSubmit()} disabled={isLoading || aboveMrp}>
          {isLoading ? t('common.saving') : mode === 'create' ? t('listing.listNow') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
