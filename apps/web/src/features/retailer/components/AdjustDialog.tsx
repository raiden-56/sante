import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { stockAdjustSchema } from '@santhe/shared';
import { errorCode, errorMessage } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { useRetailerAdjustMutation } from '../api';
import type { InventoryRowDTO } from '../types';
import { IntField } from './MoneyFields';

type Form = z.input<typeof stockAdjustSchema>;
const TYPES = ['INWARD', 'ADJUSTMENT', 'DAMAGED', 'EXPIRED', 'RETURN'] as const;
const REMOVING: ReadonlyArray<Form['type']> = ['DAMAGED', 'EXPIRED'];

/** Manual stock change with optimistic locking (expectedVersion = the version the table showed). */
export function AdjustDialog({ shopId, row, onClose }: { shopId: string; row: InventoryRowDTO | null; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [qty, setQty] = useState<number>(NaN);
  const [adjust, { isLoading, error, reset: resetMutation }] = useRetailerAdjustMutation();
  const { control, handleSubmit, reset, setValue, watch, formState } = useForm<Form>({ resolver: zodResolver(stockAdjustSchema) });
  const type = watch('type');

  useEffect(() => {
    if (row) {
      resetMutation();
      setDirection('add');
      setQty(NaN);
      reset({ variantId: row.variantId, delta: 0, type: 'INWARD', reason: '', expectedVersion: row.version });
    }
  }, [row, reset, resetMutation]);

  // Damage and expiry always remove stock; inward and returns always add.
  useEffect(() => {
    if (type && REMOVING.includes(type)) setDirection('remove');
    else if (type === 'INWARD' || type === 'RETURN') setDirection('add');
  }, [type]);

  useEffect(() => {
    setValue('delta', Number.isFinite(qty) ? (direction === 'add' ? qty : -qty) : 0, { shouldValidate: formState.isSubmitted });
  }, [qty, direction, setValue, formState.isSubmitted]);

  const after = row && Number.isFinite(qty) ? row.availableQty + (direction === 'add' ? qty : -qty) : null;
  const tooMany = after !== null && after < 0;

  const onSubmit = handleSubmit(async (values) => {
    if (!row || tooMany || !Number.isFinite(qty) || qty <= 0) return;
    try {
      await adjust({ shopId, body: { variantId: row.variantId, delta: values.delta, type: values.type, reason: values.reason, expectedVersion: row.version } }).unwrap();
      toast(t('adjust.done'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  });

  const serverMsg = error ? (errorCode(error) === 'STALE_VERSION' ? t('adjust.stale') : errorCode(error) === 'INSUFFICIENT_STOCK' ? t('adjust.insufficient') : errorMessage(error)) : null;

  return (
    <Dialog open={!!row} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('adjust.title')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {row && (
          <Box>
            <Typography fontWeight={600}>{row.productName}</Typography>
            <Typography variant="body2" color="text.secondary">
              {row.variantLabel} · {t('adjust.current', { count: row.availableQty })}
            </Typography>
          </Box>
        )}
        <Controller
          name="type"
          control={control}
          render={({ field }) => (
            <TextField {...field} value={field.value ?? 'INWARD'} select label={t('adjust.type')}>
              {TYPES.map((x) => (
                <MenuItem key={x} value={x}>
                  {t(`adjust.types.${x}`)}
                </MenuItem>
              ))}
            </TextField>
          )}
        />
        <ToggleButtonGroup exclusive fullWidth value={direction} onChange={(_, v: 'add' | 'remove' | null) => v && setDirection(v)} disabled={type !== 'ADJUSTMENT'} aria-label={t('adjust.direction')}>
          <ToggleButton value="add">{t('adjust.add')}</ToggleButton>
          <ToggleButton value="remove">{t('adjust.remove')}</ToggleButton>
        </ToggleButtonGroup>
        <IntField
          label={t('adjust.quantity')}
          value={qty}
          onChange={(n) => setQty(n < 0 ? Math.abs(n) : n)}
          error={(formState.isSubmitted && (!Number.isFinite(qty) || qty <= 0)) || tooMany}
          helperText={tooMany ? t('adjust.insufficient') : after !== null ? t('adjust.after', { count: after }) : t('adjust.quantityHint')}
        />
        <Controller
          name="reason"
          control={control}
          render={({ field }) => <TextField {...field} value={field.value ?? ''} label={t('adjust.reason')} error={!!formState.errors.reason} helperText={formState.errors.reason ? t('adjust.reasonRequired') : t('adjust.reasonHint')} />}
        />
        {serverMsg && <Alert severity="error">{serverMsg}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={() => void onSubmit()} disabled={isLoading || tooMany}>
          {isLoading ? t('common.saving') : t('adjust.submit')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
