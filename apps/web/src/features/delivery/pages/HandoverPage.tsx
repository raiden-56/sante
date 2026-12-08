import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { errorCode, errorMessage } from '@/shared/api/baseApi';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useAssignmentQuery, useCompleteDeliveryMutation } from '../api';
import { useDeliveryError } from '../hooks';
import { OtpInput } from '../components/OtpInput';
import { InfoRow, SuccessMark } from '../components/TaskBits';
import { attemptsLeftFrom, vibrate } from '../utils';

export function HandoverPage() {
  const { assignmentId = '' } = useParams();
  const { t } = useTranslation('delivery');
  const describeError = useDeliveryError();
  const q = useAssignmentQuery(assignmentId);
  const [complete, state] = useCompleteDeliveryMutation();
  const [otp, setOtp] = useState('');
  const [error, setError] = useState<{ code: string | null; text: string } | null>(null);
  const [done, setDone] = useState(false);

  if (q.isLoading) return <LoadingSkeleton variant="detail" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const a = q.data;
  const o = a.order;
  const paymentVerified = o.payment?.status === 'VERIFIED';
  const complete4 = /^\d{4}$/.test(otp);

  if (done || a.status === 'DELIVERED') {
    return (
      <Card>
        <SuccessMark
          title={t('handover.doneTitle')}
          body={
            <>
              {t('handover.doneBody', { number: o.orderNumber })}
              <Typography fontWeight={700} fontSize={22} color="primary.main" sx={{ mt: 1 }}>
                {t('handover.earned', { amount: formatINR(a.earningPaise) })}
              </Typography>
            </>
          }
        >
          <Button fullWidth size="large" variant="contained" component={RouterLink} to="/delivery" sx={{ minHeight: 56 }}>
            {t('handover.backHome')}
          </Button>
        </SuccessMark>
      </Card>
    );
  }

  const submit = async () => {
    if (!complete4) return;
    setError(null);
    try {
      await complete({ id: a.id, otp }).unwrap();
      vibrate([40, 60, 160]);
      setDone(true);
    } catch (e) {
      const code = errorCode(e);
      let text = describeError(e);
      if (code === 'OTP_INVALID') {
        const left = attemptsLeftFrom(errorMessage(e, ''));
        text = left != null ? t('handover.otpInvalidLeft', { count: left }) : t('errors.OTP_INVALID');
        setOtp('');
        vibrate([80, 40, 80]);
      }
      setError({ code, text });
    }
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h2" component="h1">
          {t('handover.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          #{o.orderNumber} · {o.address.contactName}
        </Typography>
      </Box>

      {o.status !== 'OUT_FOR_DELIVERY' && (
        <Alert
          severity="warning"
          action={
            <Button component={RouterLink} to={`/delivery/tasks/${a.id}`} color="inherit" size="small">
              {t('handover.openTask')}
            </Button>
          }
        >
          {t('handover.startTripFirst')}
        </Alert>
      )}

      {!paymentVerified && (
        <Alert
          severity="warning"
          action={
            <Button component={RouterLink} to={`/delivery/tasks/${a.id}/payment`} color="inherit" size="small">
              {t('handover.goToPayment')}
            </Button>
          }
        >
          {o.paymentType === 'COD' ? t('handover.recordCashFirst') : t('handover.verifyFirst')}
        </Alert>
      )}

      <Card>
        <CardContent>
          <Typography textAlign="center" fontWeight={600}>
            {t('handover.askOtp')}
          </Typography>
          <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ mb: 2.5 }}>
            {t('handover.otpHint')}
          </Typography>
          <OtpInput value={otp} onChange={setOtp} label={t('handover.otpLabel')} error={error?.code === 'OTP_INVALID'} disabled={state.isLoading} autoFocus />
          <Box sx={{ mt: 2 }}>
            <InfoRow label={t('payment.orderAmount')} value={formatINR(o.totalPaise)} />
            <InfoRow label={t('payment.status')} value={paymentVerified ? t('handover.paid') : t('handover.unpaid')} strong />
          </Box>
        </CardContent>
      </Card>

      {error && (
        <Alert
          severity="error"
          action={
            error.code === 'PAYMENT_NOT_VERIFIED' ? (
              <Button component={RouterLink} to={`/delivery/tasks/${a.id}/payment`} color="inherit" size="small">
                {t('handover.goToPayment')}
              </Button>
            ) : undefined
          }
        >
          {error.text}
        </Alert>
      )}

      <Button fullWidth size="large" variant="contained" disabled={!complete4 || state.isLoading} onClick={() => void submit()} sx={{ minHeight: 56 }}>
        {state.isLoading ? t('common.wait') : t('handover.complete')}
      </Button>
    </Stack>
  );
}
