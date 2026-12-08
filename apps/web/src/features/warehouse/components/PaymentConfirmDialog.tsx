import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, Stack, TextField, Typography } from '@mui/material';
import { formatINR, rupeesToPaise } from '@santhe/shared';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { useWhVerifyPaymentMutation } from '../api';
import type { PaymentRow } from '../types';

function newKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  // RFC 4122 v4 fallback for older browsers.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Manual UPI confirmation by warehouse staff. The merchant-side checkbox is mandatory; a fresh idempotency key
 * is created each time the dialog opens, so a double tap or retry never records the payment twice.
 */
export function PaymentConfirmDialog({ payment, onClose }: { payment: PaymentRow | null; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const [verify, { isLoading, error, reset }] = useWhVerifyPaymentMutation();
  const [checked, setChecked] = useState(false);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [key, setKey] = useState('');

  useEffect(() => {
    if (!payment) return;
    setChecked(false);
    setReference('');
    setAmount(((payment.amountPaise - payment.receivedPaise) / 100).toFixed(2));
    setKey(newKey());
    reset();
  }, [payment, reset]);

  const amountPaise = rupeesToPaise(Number(amount) || 0);
  const valid = checked && amountPaise > 0;

  const submit = async () => {
    if (!payment || !valid) return;
    try {
      await verify({ orderId: payment.orderId, merchantSideConfirmed: true, amountReceivedPaise: amountPaise, transactionRef: reference.trim() || null, idempotencyKey: key }).unwrap();
      toast(t('payment.done'), 'success');
      onClose();
    } catch {
      /* shown inline */
    }
  };

  return (
    <Dialog open={!!payment} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('payment.title')}</DialogTitle>
      <DialogContent>
        {payment && (
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Typography fontWeight={600}>{t('payment.order', { number: payment.orderNumber, amount: formatINR(payment.amountPaise) })}</Typography>
            {payment.receivedPaise > 0 && (
              <Typography variant="body2" color="text.secondary">
                {t('payment.received', { amount: formatINR(payment.receivedPaise), total: formatINR(payment.amountPaise) })}
              </Typography>
            )}
            {payment.customerReference && (
              <Typography variant="body2" color="text.secondary">
                {t('payment.customerRef', { ref: payment.customerReference })}
              </Typography>
            )}
            <FormControlLabel
              control={<Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} />}
              label={t('payment.checked')}
              sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.5 } }}
            />
            <TextField
              label={t('payment.amount')}
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
              slotProps={{ htmlInput: { inputMode: 'decimal' } }}
              error={amountPaise <= 0}
            />
            <TextField label={t('payment.reference')} value={reference} onChange={(e) => setReference(e.target.value)} slotProps={{ htmlInput: { maxLength: 40 } }} />
            {error && <Alert severity="error">{errorMessage(error)}</Alert>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" size="large" disabled={!valid || isLoading} onClick={() => void submit()} title={!checked ? t('payment.mustCheck') : undefined}>
          {t('payment.confirm')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
