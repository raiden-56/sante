import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR, type PaymentDTO } from '@santhe/shared';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { SlideToConfirm } from '@/shared/components/SlideToConfirm';
import { errorCode } from '@/shared/api/baseApi';
import { useAssignmentQuery, useOrderPaymentQuery, useVerifyPaymentMutation } from '../api';
import { useDeliveryError, useFormatDate } from '../hooks';
import { InfoRow, SuccessMark } from '../components/TaskBits';
import { CONFIRMABLE_PAYMENT, newIdempotencyKey, paiseToRupeesInput, rupeesInputToPaise, vibrate } from '../utils';

/**
 * Rider-side payment confirmation. The rider must check the merchant app (UPI) or count the cash (COD),
 * tick the declaration and slide. One idempotency key is kept across retries until the server accepts,
 * so a retry after a dropped connection can never record the money twice.
 */
export function PaymentPage() {
  const { assignmentId = '' } = useParams();
  const { t } = useTranslation('delivery');
  const assignment = useAssignmentQuery(assignmentId);
  const orderId = assignment.data?.order.id;
  const payment = useOrderPaymentQuery(orderId ?? '', { skip: !orderId, pollingInterval: 5_000 });

  if (assignment.isLoading || (orderId && payment.isLoading)) return <LoadingSkeleton variant="detail" />;
  if (assignment.error || !assignment.data) return <ErrorState error={assignment.error} onRetry={() => void assignment.refetch()} />;
  if (payment.error) return <ErrorState error={payment.error} onRetry={() => void payment.refetch()} />;
  if (!payment.data) return <Alert severity="warning">{t('payment.none')}</Alert>;

  return <PaymentForm assignmentId={assignmentId} order={assignment.data.order} payment={payment.data} onRefresh={() => void payment.refetch()} />;
}

function PaymentForm({
  assignmentId,
  order,
  payment,
  onRefresh,
}: {
  onRefresh: () => void;
  assignmentId: string;
  order: { id: string; orderNumber: string; totalPaise: number; source: { name: string }; status: string };
  payment: PaymentDTO;
}) {
  const { t } = useTranslation('delivery');
  const fmt = useFormatDate();
  const describeError = useDeliveryError();
  const [verify] = useVerifyPaymentMutation();
  const isCod = payment.type === 'COD';
  const duePaise = Math.max(0, payment.amountPaise - payment.receivedPaise);

  const [amount, setAmount] = useState(() => paiseToRupeesInput(duePaise));
  const [txnRef, setTxnRef] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justVerified, setJustVerified] = useState<PaymentDTO | null>(null);
  const [slideKey, setSlideKey] = useState(0);
  // Kept until the server accepts the confirmation; a retry re-sends the same key.
  const keyRef = useRef<string | null>(null);

  // If the due amount changes underneath us (partial payment recorded elsewhere), refresh the suggestion.
  const lastDue = useRef(duePaise);
  useEffect(() => {
    if (lastDue.current !== duePaise) {
      lastDue.current = duePaise;
      setAmount(paiseToRupeesInput(duePaise));
    }
  }, [duePaise]);

  const amountPaise = rupeesInputToPaise(amount);
  const amountInvalid = amountPaise == null || amountPaise <= 0;
  const partial = amountPaise != null && amountPaise > 0 && amountPaise < duePaise;
  const over = amountPaise != null && amountPaise > duePaise;
  const verified = justVerified ?? (payment.status === 'VERIFIED' ? payment : null);
  const merchant = payment.merchant;

  if (verified) {
    const last = [...verified.verifications].reverse().find((v) => v.action === 'CONFIRM');
    return (
      <Card>
        <SuccessMark
          title={isCod ? t('payment.cashRecorded') : t('payment.verifiedTitle')}
          body={
            <>
              <Typography fontWeight={700} fontSize={22} color="text.primary">
                {formatINR(verified.receivedPaise)}
              </Typography>
              {last && (
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                  {t('payment.verifiedBy', { name: last.actorName, time: fmt(last.createdAt) })}
                  {last.transactionRef ? ` · ${t('payment.refShort', { ref: last.transactionRef })}` : ''}
                </Typography>
              )}
            </>
          }
        >
          <Button fullWidth size="large" variant="contained" component={RouterLink} to={`/delivery/tasks/${assignmentId}/handover`} sx={{ minHeight: 56 }}>
            {t('payment.toHandover')}
          </Button>
          <Button fullWidth component={RouterLink} to={`/delivery/tasks/${assignmentId}`} sx={{ mt: 1 }}>
            {t('payment.backToTask')}
          </Button>
        </SuccessMark>
      </Card>
    );
  }

  const confirmable = CONFIRMABLE_PAYMENT.includes(payment.status) && !['CANCELLED', 'REJECTED'].includes(order.status);

  const onConfirm = async () => {
    if (amountPaise == null) throw new Error('invalid amount');
    setError(null);
    keyRef.current ??= newIdempotencyKey();
    try {
      const result = await verify({
        orderId: order.id,
        amountReceivedPaise: amountPaise,
        transactionRef: isCod ? null : txnRef.trim() || null,
        idempotencyKey: keyRef.current,
      }).unwrap();
      keyRef.current = null;
      vibrate([40, 60, 120]);
      if (result.status === 'VERIFIED') setJustVerified(result);
      else {
        // Partial payment recorded – keep collecting the rest with a fresh key.
        setConfirmed(false);
        setSlideKey((k) => k + 1);
        setError(t('payment.partialRecorded', { amount: formatINR(result.amountPaise - result.receivedPaise) }));
      }
    } catch (e) {
      if (errorCode(e) === 'ALREADY_VERIFIED') {
        keyRef.current = null;
        onRefresh();
        return;
      }
      setError(describeError(e));
      throw e;
    }
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Typography variant="h2" component="h1">
          {isCod ? t('payment.codTitle') : t('payment.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          #{order.orderNumber}
        </Typography>
      </Box>

      <Card>
        <CardContent>
          <InfoRow label={t('payment.orderNumber')} value={`#${order.orderNumber}`} />
          <InfoRow label={t('payment.orderAmount')} value={formatINR(payment.amountPaise)} strong />
          {payment.receivedPaise > 0 && <InfoRow label={t('payment.alreadyReceived')} value={formatINR(payment.receivedPaise)} />}
          {payment.receivedPaise > 0 && <InfoRow label={t('payment.stillDue')} value={formatINR(duePaise)} strong />}
          <InfoRow label={t('payment.merchant')} value={merchant?.merchantName ?? order.source.name} />
          <InfoRow label={t('payment.status')} value={<StatusChip status={payment.status} />} />
        </CardContent>
      </Card>

      {!isCod && merchant && (
        <Card>
          <CardContent className="flex items-center gap-3">
            <Box
              component="img"
              src={merchant.qrImageUrl}
              alt={t('payment.qrAlt', { name: merchant.merchantName })}
              sx={{ width: 112, height: 112, objectFit: 'contain', borderRadius: 1, border: 1, borderColor: 'divider', bgcolor: '#fff', flexShrink: 0 }}
            />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="caption" color="text.secondary">
                {t('payment.merchantQr')}
              </Typography>
              <Typography fontWeight={700}>{t(`payment.providers.${merchant.provider}`)}</Typography>
              {merchant.upiId && (
                <Typography variant="body2" sx={{ wordBreak: 'break-all' }}>
                  {merchant.upiId}
                </Typography>
              )}
              {merchant.ownershipStatus !== 'APPROVED' && (
                <Typography variant="caption" color="warning.main">
                  {t('payment.qrNotVerified')}
                </Typography>
              )}
            </Box>
          </CardContent>
        </Card>
      )}

      {!isCod && (
        <Alert severity={payment.customerReference ? 'warning' : 'info'} variant="outlined">
          {payment.customerReference ? (
            <>
              <strong>{t('payment.customerSays')}</strong> {t('payment.customerRef', { ref: payment.customerReference })}
              <br />
              {t('payment.notProof')}
            </>
          ) : (
            t('payment.noCustomerRef')
          )}
        </Alert>
      )}

      {!confirmable ? (
        <Alert severity="error">{t('payment.notConfirmable', { status: t(`status.${payment.status}`, { ns: 'common' }) })}</Alert>
      ) : (
        <Card>
          <CardContent>
            <Stack spacing={2}>
              {!isCod && (
                <TextField
                  label={t('payment.txnRef')}
                  helperText={t('payment.txnRefHint')}
                  value={txnRef}
                  onChange={(e) => setTxnRef(e.target.value.slice(0, 40))}
                  inputProps={{ autoCapitalize: 'characters', autoComplete: 'off' }}
                />
              )}
              <TextField
                label={isCod ? t('payment.cashReceived') : t('payment.amountReceived')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                error={amount.length > 0 && amountInvalid}
                helperText={
                  amount.length > 0 && amountInvalid
                    ? t('payment.amountInvalid')
                    : partial
                      ? t('payment.partialWarning', { amount: formatINR(duePaise - (amountPaise ?? 0)) })
                      : over
                        ? t('payment.overWarning')
                        : ' '
                }
                slotProps={{
                  input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
                  htmlInput: { inputMode: 'decimal' },
                }}
              />
              <FormControlLabel
                control={<Checkbox checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />}
                label={
                  <Typography variant="body2" fontWeight={600}>
                    {isCod ? t('payment.codDeclaration', { amount: amountPaise ? formatINR(amountPaise) : '₹–' }) : t('payment.upiDeclaration')}
                  </Typography>
                }
                sx={{ alignItems: 'flex-start', '& .MuiCheckbox-root': { pt: 0.25 } }}
              />
            </Stack>
          </CardContent>
        </Card>
      )}

      {error && <Alert severity="error">{error}</Alert>}

      {confirmable && (
        <Box sx={{ position: 'sticky', bottom: 12 }}>
          <SlideToConfirm
            key={slideKey}
            label={isCod ? t('payment.slideCod', { amount: amountPaise ? formatINR(amountPaise) : '' }) : t('payment.slideUpi')}
            successLabel={t('payment.slideDone')}
            loadingLabel={t('common.wait')}
            disabled={!confirmed || amountInvalid}
            onConfirm={onConfirm}
          />
          {!confirmed && (
            <Typography variant="caption" color="text.secondary" component="p" textAlign="center" sx={{ mt: 1 }}>
              {t('payment.tickFirst')}
            </Typography>
          )}
        </Box>
      )}
    </Stack>
  );
}
