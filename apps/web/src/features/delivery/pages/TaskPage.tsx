import { useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  FormControlLabel,
  Stack,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR } from '@santhe/shared';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useAssignmentQuery, useConfirmPickupMutation, useStartTripMutation } from '../api';
import { useDeliveryError, useFormatDate } from '../hooks';
import { InfoRow, PlaceCard, SuccessMark, TaskStepper } from '../components/TaskBits';
import { currentTaskStep, vibrate } from '../utils';

export function TaskPage() {
  const { assignmentId = '' } = useParams();
  const { t } = useTranslation('delivery');
  const toast = useToast();
  const fmt = useFormatDate();
  const describeError = useDeliveryError();
  const q = useAssignmentQuery(assignmentId, { pollingInterval: 20_000 });
  const [pickup, pickupState] = useConfirmPickupMutation();
  const [start, startState] = useStartTripMutation();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  if (q.isLoading) return <LoadingSkeleton variant="detail" />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => void q.refetch()} title={t('task.loadError')} />;

  const a = q.data;
  const o = a.order;
  const payment = o.payment;
  const step = currentTaskStep(a.status, o.status, payment?.status);
  const closed = ['CANCELLED', 'REJECTED', 'REASSIGNED'].includes(a.status) || ['CANCELLED', 'REJECTED'].includes(o.status);
  const items = o.items.filter((i) => !i.isUnavailable);
  const allChecked = items.every((i) => checked[i.id]);
  const addr = o.address;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setError(null);
    try {
      await fn();
      vibrate(30);
      toast(ok, 'success');
    } catch (e) {
      setError(describeError(e));
    }
  };

  return (
    <Stack spacing={2}>
      <Box>
        <Box className="flex items-center justify-between gap-2">
          <Typography variant="h2" component="h1">
            #{o.orderNumber}
          </Typography>
          <StatusChip status={o.status} />
        </Box>
        <Typography variant="body2" color="text.secondary">
          {t('task.earningLine', { amount: formatINR(a.earningPaise), km: o.distanceKm.toFixed(1) })}
        </Typography>
      </Box>

      {closed ? (
        <Alert severity="warning">
          {t('task.closed')} {o.cancelReason ? `(${o.cancelReason})` : ''}
        </Alert>
      ) : a.status === 'OFFERED' ? (
        <Alert severity="info" action={<Button component={RouterLink} to="/delivery" color="inherit" size="small">{t('nav.home')}</Button>}>
          {t('task.stillOffered')}
        </Alert>
      ) : step === 5 ? (
        <Card>
          <SuccessMark title={t('task.deliveredTitle')} body={t('task.deliveredBody', { time: fmt(o.timeline.at(-1)?.at) })} />
        </Card>
      ) : (
        <Card sx={{ py: 1.5 }}>
          <TaskStepper active={step} />
        </Card>
      )}

      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Pickup */}
      {step <= 1 && !closed && (
        <PlaceCard
          title={t('task.pickupFrom')}
          name={o.source.name}
          lines={[o.source.addressLine]}
          point={o.source}
          phone={o.source.phone}
          callLabel={t('task.callStore')}
        />
      )}

      {/* Items checklist */}
      {!closed && step <= 1 && (
        <Card>
          <CardContent>
            <Typography variant="h5">{t('task.itemsTitle', { count: items.length })}</Typography>
            <Typography variant="body2" color="text.secondary">
              {step === 0 ? t('task.itemsHint') : t('task.itemsDone')}
            </Typography>
            <Stack sx={{ mt: 1 }}>
              {items.map((i) => (
                <FormControlLabel
                  key={i.id}
                  disabled={step > 0}
                  control={
                    <Checkbox
                      checked={step > 0 || !!checked[i.id]}
                      onChange={(e) => setChecked((c) => ({ ...c, [i.id]: e.target.checked }))}
                    />
                  }
                  label={
                    <Typography variant="body2">
                      <strong>{i.quantity} ×</strong> {i.productName} <span style={{ opacity: 0.7 }}>({i.variantLabel})</span>
                    </Typography>
                  }
                  sx={{ py: 0.25, alignItems: 'center' }}
                />
              ))}
            </Stack>
            {o.items.length !== items.length && (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {t('task.unavailableItems', { count: o.items.length - items.length })}
              </Alert>
            )}
          </CardContent>
        </Card>
      )}

      {/* Drop */}
      {!closed && step < 5 && (
        <PlaceCard
          title={t('task.deliverTo')}
          name={addr.contactName}
          lines={[addr.line1, addr.line2, addr.landmark ? t('task.landmark', { landmark: addr.landmark }) : null, `${addr.city} ${addr.pincode}`]}
          point={addr}
          origin={step >= 1 ? o.source : null}
          phone={o.contactPhone || null}
          callLabel={t('task.callCustomer')}
        >
          {o.deliveryInstructions && (
            <Alert severity="info" icon={false} sx={{ mt: 1, py: 0 }}>
              <strong>{t('task.instructions')}:</strong> {o.deliveryInstructions}
            </Alert>
          )}
        </PlaceCard>
      )}

      {/* Payment summary */}
      {payment && !closed && (
        <Card>
          <CardContent>
            <Typography variant="h5">{t('task.paymentTitle')}</Typography>
            <InfoRow label={t('payment.orderAmount')} value={formatINR(o.totalPaise)} strong />
            <InfoRow label={t('payment.method')} value={payment.type === 'COD' ? t('payment.cod') : t('payment.upi')} />
            <InfoRow label={t('payment.status')} value={<StatusChip status={payment.status} />} />
          </CardContent>
        </Card>
      )}

      {/* Primary action for the current step */}
      {!closed && a.status !== 'OFFERED' && step < 5 && (
        <Box sx={{ position: 'sticky', bottom: 12, pt: 1 }}>
          {step === 0 && (
            <Button
              fullWidth
              size="large"
              variant="contained"
              disabled={!allChecked || pickupState.isLoading}
              onClick={() => void run(() => pickup(a.id).unwrap(), t('task.pickedUpToast'))}
              sx={{ minHeight: 56 }}
            >
              {pickupState.isLoading ? t('common.wait') : allChecked ? t('task.confirmPickup') : t('task.checkAllItems')}
            </Button>
          )}
          {step === 1 && (
            <Button
              fullWidth
              size="large"
              variant="contained"
              disabled={startState.isLoading}
              onClick={() => void run(() => start(a.id).unwrap(), t('task.startedToast'))}
              sx={{ minHeight: 56 }}
            >
              {startState.isLoading ? t('common.wait') : t('task.startTrip')}
            </Button>
          )}
          {(step === 2 || step === 3) && (
            <Button fullWidth size="large" variant="contained" component={RouterLink} to={`/delivery/tasks/${a.id}/payment`} sx={{ minHeight: 56 }}>
              {payment?.type === 'COD' ? t('task.collectCash', { amount: formatINR(o.totalPaise) }) : t('task.verifyPayment')}
            </Button>
          )}
          {step === 4 && (
            <Button fullWidth size="large" variant="contained" component={RouterLink} to={`/delivery/tasks/${a.id}/handover`} sx={{ minHeight: 56 }}>
              {t('task.handover')}
            </Button>
          )}
          {step <= 1 && payment && payment.status !== 'VERIFIED' && payment.type === 'UPI_QR' && (
            <Button fullWidth component={RouterLink} to={`/delivery/tasks/${a.id}/payment`} sx={{ mt: 1 }}>
              {t('task.paymentEarly')}
            </Button>
          )}
        </Box>
      )}
    </Stack>
  );
}
