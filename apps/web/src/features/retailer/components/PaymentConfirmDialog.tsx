import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { useRetailerVerifyPaymentMutation } from '../api';
import { RupeeField } from './MoneyFields';

/**
 * Merchant-side UPI confirmation. The shop owner must tick that they checked their merchant app / bank
 * statement. A fresh idempotency key is generated every time the dialog opens, so a double tap records once.
 */
export function PaymentConfirmDialog({
  open,
  onClose,
  orderId,
  orderNumber,
  amountPaise,
  receivedPaise,
  customerReference,
}: {
  open: boolean;
  onClose: () => void;
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  receivedPaise: number;
  customerReference?: string | null;
}) {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const due = Math.max(0, amountPaise - receivedPaise);
  const [checked, setChecked] = useState(false);
  const [amount, setAmount] = useState(due);
  const [reference, setReference] = useState('');
  const [key, setKey] = useState('');
  const [verify, { isLoading, error, reset }] = useRetailerVerifyPaymentMutation();

  useEffect(() => {
    if (open) {
      setChecked(false);
      setAmount(due);
      // Never pre-fill with the customer's UTR: it is a claim, not proof. The merchant types what they see.
      setReference('');
      setKey(crypto.randomUUID());
      reset();
    }
  }, [open, due, customerReference, reset]);

  const amountValid = Number.isFinite(amount) && amount > 0;

  const confirm = async () => {
    try {
      const payment = await verify({ orderId, amountReceivedPaise: amount, transactionRef: reference.trim() || null, idempotencyKey: key }).unwrap();
      toast(payment.status === 'VERIFIED' ? t('paymentDialog.success') : t('paymentDialog.partial'), 'success');
      onClose();
    } catch {
      /* shown inline */
    }
  };

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="pay-confirm-title">
      <DialogTitle id="pay-confirm-title">{t('paymentDialog.title', { number: orderNumber })}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box className="flex justify-between gap-2">
          <Typography color="text.secondary">{t('paymentDialog.amountDue')}</Typography>
          <Typography fontWeight={700}>{formatINR(due)}</Typography>
        </Box>
        {receivedPaise > 0 && (
          <Typography variant="body2" color="text.secondary">
            {t('paymentDialog.alreadyReceived', { amount: formatINR(receivedPaise) })}
          </Typography>
        )}
        {customerReference && (
          <Alert severity="info" variant="outlined">
            {t('paymentDialog.customerRef', { ref: customerReference })}
          </Alert>
        )}
        <FormControlLabel
          control={<Checkbox checked={checked} onChange={(e) => setChecked(e.target.checked)} />}
          label={<Typography variant="body2">{t('paymentDialog.checkbox')}</Typography>}
          sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.5 } }}
        />
        <RupeeField
          label={t('paymentDialog.amount')}
          value={amount}
          onChange={setAmount}
          error={!amountValid}
          helperText={!amountValid ? t('paymentDialog.invalidAmount') : amount < due ? t('paymentDialog.partialHint') : ' '}
        />
        <TextField label={t('paymentDialog.reference')} value={reference} onChange={(e) => setReference(e.target.value)} helperText={t('paymentDialog.referenceHint')} slotProps={{ htmlInput: { maxLength: 40 } }} />
        {error && <Alert severity="error">{errorMessage(error)}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={() => void confirm()} disabled={!checked || !amountValid || isLoading}>
          {isLoading ? t('paymentDialog.confirming') : t('paymentDialog.confirm', { amount: amountValid ? formatINR(amount) : '' })}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
