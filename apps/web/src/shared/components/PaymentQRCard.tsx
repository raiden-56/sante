import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Divider, Stack, TextField, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import VerifiedOutlinedIcon from '@mui/icons-material/VerifiedOutlined';
import { useTranslation } from 'react-i18next';
import { formatINR, type PaymentDTO } from '@santhe/shared';
import { StatusChip } from './StatusChip';

export interface PaymentQRCardProps {
  /** Payment for one order (from GET /orders/:id/payment). */
  payment: PaymentDTO;
  /** Customer taps "I have paid". `transactionRef` is the optional UTR; it is informational only. */
  onReportPaid: (transactionRef: string | null) => Promise<void> | void;
  /** True while the report request is in flight. */
  reporting?: boolean;
}

const PROVIDER_LABEL: Record<string, string> = {
  PHONEPE: 'PhonePe',
  GOOGLE_PAY: 'Google Pay',
  PAYTM: 'Paytm',
  BANK_MERCHANT: 'Bank UPI',
  OTHER_UPI: 'UPI',
};

/**
 * Manual UPI payment to the fulfilling store's verified merchant QR.
 * Shows the merchant, the QR, the exact amount and step-by-step instructions; "Open UPI app"
 * appears only when the API built a upi:// link from a verified UPI ID. Reporting payment moves it
 * to "awaiting verification" – it is never treated as proof.
 */
export function PaymentQRCard({ payment, onReportPaid, reporting }: PaymentQRCardProps) {
  const { t } = useTranslation('customer');
  const [utr, setUtr] = useState(payment.customerReference ?? '');
  const merchant = payment.merchant;
  const amount = formatINR(payment.amountPaise);
  const utrTrimmed = utr.trim();
  const utrInvalid = utrTrimmed.length > 0 && (utrTrimmed.length < 6 || utrTrimmed.length > 40);
  const canReport = ['PENDING', 'AWAITING_VERIFICATION', 'FAILED'].includes(payment.status);
  const isSample = !!merchant?.qrImageUrl.includes('/qr/sample-');

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <Box className="flex items-start justify-between gap-2">
          <Box>
            <Typography variant="caption" color="text.secondary">
              {t('payment.payTo')}
            </Typography>
            <Typography variant="h4" component="p" className="flex items-center gap-1">
              {merchant?.merchantName ?? '—'}
              {merchant?.ownershipStatus === 'APPROVED' && <VerifiedOutlinedIcon color="primary" fontSize="small" aria-label="Verified merchant" />}
            </Typography>
            {merchant && (
              <Typography variant="caption" color="text.secondary">
                {PROVIDER_LABEL[merchant.provider] ?? merchant.provider}
                {merchant.upiId ? ` · ${merchant.upiId}` : ''}
              </Typography>
            )}
          </Box>
          <StatusChip status={payment.status} />
        </Box>

        {!merchant ? (
          <Alert severity="warning">{t('payment.noQr')}</Alert>
        ) : (
          <Box className="flex flex-col items-center gap-2">
            {isSample && (
              <Alert severity="error" variant="outlined" sx={{ width: '100%' }}>
                {t('payment.sample')}
              </Alert>
            )}
            <Box
              component="img"
              src={merchant.qrImageUrl}
              alt={`UPI QR – ${merchant.merchantName}`}
              sx={{ width: 240, maxWidth: '100%', aspectRatio: '1 / 1', objectFit: 'contain', bgcolor: '#fff', borderRadius: 1, border: 1, borderColor: 'divider', p: 1 }}
            />
            <Box className="text-center">
              <Typography variant="caption" color="text.secondary">
                {t('payment.amount')}
              </Typography>
              <Typography fontSize={28} fontWeight={800} data-testid="pay-amount">
                {amount}
              </Typography>
            </Box>
            {payment.upiIntentUrl && (
              <Button href={payment.upiIntentUrl} variant="outlined" endIcon={<OpenInNewIcon />} fullWidth>
                {t('payment.openUpi')}
              </Button>
            )}
          </Box>
        )}

        <Divider />
        <Box>
          <Typography variant="h6" component="h3" sx={{ mb: 1 }}>
            {t('payment.stepsTitle')}
          </Typography>
          <Box component="ol" sx={{ m: 0, pl: 2.5, display: 'grid', gap: 0.75 }}>
            {[t('payment.step1'), t('payment.step2', { amount }), t('payment.step3'), t('payment.step4')].map((s, i) => (
              <Typography key={i} component="li" variant="body2">
                {s}
              </Typography>
            ))}
          </Box>
        </Box>

        {payment.status === 'VERIFIED' ? (
          <Alert severity="success">{t('payment.verified')}</Alert>
        ) : payment.status === 'AWAITING_VERIFICATION' ? (
          <Alert severity="info">{t('payment.awaiting')}</Alert>
        ) : null}

        {canReport && merchant && (
          <Stack spacing={1.5}>
            <TextField
              label={t('payment.utrLabel')}
              value={utr}
              onChange={(e) => setUtr(e.target.value.replace(/\s/g, ''))}
              helperText={utrInvalid ? '6–40 characters' : t('payment.utrHint')}
              error={utrInvalid}
              slotProps={{ htmlInput: { inputMode: 'text', autoComplete: 'off', maxLength: 40 } }}
            />
            <Button variant="contained" size="large" disabled={reporting || utrInvalid} onClick={() => void onReportPaid(utrTrimmed || null)}>
              {t('payment.iHavePaid')}
            </Button>
          </Stack>
        )}

        <Alert severity="warning" variant="outlined" icon={false}>
          <Typography variant="body2">{t('payment.verifyNote')}</Typography>
          <Typography variant="body2" sx={{ mt: 0.5 }}>
            {t('payment.screenshotNote')}
          </Typography>
        </Alert>
      </CardContent>
    </Card>
  );
}
