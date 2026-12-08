import { useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS, type OrderDetailDTO } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCan, useHasRole } from '@/shared/components/Guards';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import {
  useCoreCancelOrderMutation,
  useCoreDisputePaymentMutation,
  useCoreOrderDetailQuery,
  useCoreReassignCandidatesQuery,
  useCoreReassignOrderMutation,
  useCoreReversePaymentMutation,
} from '../../api/coreApi';
import { fmtDateTime, formatINR } from '../../utils/format';

type Action = 'cancel' | 'reassign' | 'reverse' | 'dispute' | null;

const REVERSIBLE = ['VERIFIED', 'PARTIALLY_PAID', 'DISPUTED'];

function Row({ label, value }: { label: ReactNode; value: ReactNode }) {
  return (
    <Box className="flex items-start justify-between gap-3 py-0.5">
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ textAlign: 'right', fontWeight: 500 }}>
        {value}
      </Typography>
    </Box>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <Typography variant="h6" component="h3" sx={{ mt: 2, mb: 0.5 }}>
      {children}
    </Typography>
  );
}

/** Which admin actions this viewer may take on this order (UI only; the API re-checks everything). */
export function orderActions(o: Pick<OrderDetailDTO, 'status' | 'allowedTransitions' | 'payment'>, can: { superAdmin: boolean; reverse: boolean }) {
  const pay = o.payment?.status;
  return {
    cancel: can.superAdmin && o.allowedTransitions.includes('CANCELLED'),
    reassign: can.superAdmin && (o.status === 'PACKED' || o.status === 'RIDER_ASSIGNED'),
    reverse: can.reverse && !!pay && REVERSIBLE.includes(pay),
    dispute: can.superAdmin && !!pay && pay !== 'REFUNDED' && pay !== 'DISPUTED',
  };
}

function Detail({ order, onDone }: { order: OrderDetailDTO; onDone: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const superAdmin = useHasRole('SUPER_ADMIN');
  const canReverse = useCan(PERMISSIONS.PAYMENT_REVERSE);
  const allowed = orderActions(order, { superAdmin, reverse: canReverse });
  const [action, setAction] = useState<Action>(null);
  const [newStatus, setNewStatus] = useState<'AWAITING_VERIFICATION' | 'DISPUTED' | 'FAILED'>('AWAITING_VERIFICATION');
  const [partnerId, setPartnerId] = useState('');
  const [cancel, cancelState] = useCoreCancelOrderMutation();
  const [reassign, reassignState] = useCoreReassignOrderMutation();
  const [reverse, reverseState] = useCoreReversePaymentMutation();
  const [dispute, disputeState] = useCoreDisputePaymentMutation();
  const riders = useCoreReassignCandidatesQuery(undefined, { skip: action !== 'reassign' });
  const busy = cancelState.isLoading || reassignState.isLoading || reverseState.isLoading || disputeState.isLoading;

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      toast(ok, 'success');
      setAction(null);
      onDone();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const p = order.payment;
  return (
    <Box>
      <Box className="flex flex-wrap gap-1.5">
        <StatusChip status={order.status} />
        {p && <StatusChip status={p.status} />}
        <StatusChip status={order.paymentType} variant="filled" />
      </Box>

      {(allowed.cancel || allowed.reassign || allowed.reverse || allowed.dispute) && (
        <Box className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t('orderDetail.actions')}>
          {allowed.reassign && (
            <Button size="small" variant="outlined" onClick={() => setAction('reassign')}>
              {t('orderDetail.reassign')}
            </Button>
          )}
          {allowed.reverse && (
            <Button size="small" variant="outlined" color="warning" onClick={() => setAction('reverse')}>
              {t('orderDetail.reverse')}
            </Button>
          )}
          {allowed.dispute && (
            <Button size="small" variant="outlined" color="warning" onClick={() => setAction('dispute')}>
              {t('orderDetail.dispute')}
            </Button>
          )}
          {allowed.cancel && (
            <Button size="small" variant="outlined" color="error" onClick={() => setAction('cancel')}>
              {t('orderDetail.cancel')}
            </Button>
          )}
        </Box>
      )}

      {order.cancelReason && (
        <Alert severity="error" variant="outlined" sx={{ mt: 2 }}>
          {t('orderDetail.cancelReason')}: {order.cancelReason}
        </Alert>
      )}

      <SectionTitle>{t('orderDetail.overview')}</SectionTitle>
      <Row label={t('orderDetail.source')} value={`${order.sourceName} (${t(`core.source.${order.sourceType}`)})`} />
      <Row label={t('orderDetail.customer')} value={order.customerName ?? order.address.contactName} />
      <Row label={t('orderDetail.phone')} value={order.contactPhone ? <a href={`tel:${order.contactPhone}`}>{order.contactPhone}</a> : '–'} />
      <Row
        label={t('orderDetail.address')}
        value={[order.address.line1, order.address.line2, order.address.landmark, `${order.address.city} ${order.address.pincode}`].filter(Boolean).join(', ')}
      />
      {order.deliveryInstructions && <Row label={t('orderDetail.instructions')} value={order.deliveryInstructions} />}
      <Row label={t('orderDetail.placed')} value={fmtDateTime(order.placedAt)} />
      <Row label={t('orderDetail.distance')} value={`${order.distanceKm.toFixed(1)} km · ETA ${order.etaMinutes} min`} />

      <SectionTitle>{t('orderDetail.items', { count: order.items.length })}</SectionTitle>
      <List dense disablePadding>
        {order.items.map((i) => (
          <ListItem key={i.id} disableGutters sx={{ opacity: i.isUnavailable ? 0.55 : 1 }}>
            <ListItemText
              primary={`${i.quantity} × ${i.productName}`}
              secondary={`${i.variantLabel}${i.isUnavailable ? ` · ${t('orderDetail.unavailable')}` : ''}`}
            />
            <Typography variant="body2" fontWeight={600}>
              {formatINR(i.lineTotalPaise)}
            </Typography>
          </ListItem>
        ))}
      </List>
      <Divider sx={{ my: 1 }} />
      <Row label={t('orderDetail.itemsTotal')} value={formatINR(order.itemsTotalPaise)} />
      {order.couponDiscountPaise > 0 && <Row label={`${t('orderDetail.coupon')} ${order.couponCode ?? ''}`} value={`− ${formatINR(order.couponDiscountPaise)}`} />}
      <Row label={t('orderDetail.deliveryFee')} value={formatINR(order.deliveryFeePaise)} />
      <Row label={t('orderDetail.handlingFee')} value={formatINR(order.handlingFeePaise)} />
      {order.taxPaise > 0 && <Row label={t('orderDetail.tax')} value={formatINR(order.taxPaise)} />}
      <Row label={<strong>{t('orderDetail.total')}</strong>} value={<strong>{formatINR(order.totalPaise)}</strong>} />
      {order.commissionPaise != null && order.sourceType === 'SHOP' && <Row label={t('orderDetail.commission')} value={formatINR(order.commissionPaise)} />}

      <SectionTitle>{t('orderDetail.rider')}</SectionTitle>
      {order.rider ? (
        <>
          <Row label={t('orderDetail.riderName')} value={order.rider.name} />
          <Row label={t('orderDetail.vehicle')} value={order.rider.vehicleNumber} />
          {order.rider.phone && <Row label={t('orderDetail.phone')} value={<a href={`tel:${order.rider.phone}`}>{order.rider.phone}</a>} />}
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t('orderDetail.noRider')}
        </Typography>
      )}

      <SectionTitle>{t('orderDetail.payment')}</SectionTitle>
      {p ? (
        <>
          <Row label={t('orderDetail.amount')} value={formatINR(p.amountPaise)} />
          <Row label={t('orderDetail.received')} value={formatINR(p.receivedPaise)} />
          {p.merchant && <Row label={t('orderDetail.merchant')} value={`${p.merchant.merchantName} · ${p.merchant.provider.replace(/_/g, ' ')}`} />}
          {p.customerReference && <Row label={t('orderDetail.customerRef')} value={`${p.customerReference} (${t('orderDetail.notProof')})`} />}
          <Typography variant="body2" fontWeight={600} sx={{ mt: 1 }}>
            {t('orderDetail.ledger')}
          </Typography>
          {p.verifications.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('orderDetail.noVerifications')}
            </Typography>
          ) : (
            <List dense disablePadding aria-label={t('orderDetail.ledger')}>
              {p.verifications.map((v) => (
                <ListItem key={v.id} disableGutters alignItems="flex-start">
                  <ListItemText
                    primary={`${t(`orderDetail.verification.${v.action}`)} · ${formatINR(v.amountPaise)}`}
                    secondary={
                      <>
                        {v.actorName} ({v.actorRole.replace(/_/g, ' ').toLowerCase()}) · {fmtDateTime(v.createdAt)}
                        {v.transactionRef && <> · {t('orderDetail.ref')} {v.transactionRef}</>}
                        {v.reason && (
                          <>
                            <br />
                            {v.reason}
                          </>
                        )}
                      </>
                    }
                  />
                </ListItem>
              ))}
            </List>
          )}
        </>
      ) : (
        <Typography variant="body2" color="text.secondary">
          {t('orderDetail.noPayment')}
        </Typography>
      )}

      <SectionTitle>{t('orderDetail.timeline')}</SectionTitle>
      <Box component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }}>
        {order.timeline.map((e, idx) => (
          <Box component="li" key={`${e.status}-${e.at}-${idx}`} className="flex gap-3 py-1">
            <Box sx={{ width: 10, height: 10, mt: 0.75, borderRadius: '50%', bgcolor: idx === order.timeline.length - 1 ? 'primary.main' : 'divider', flexShrink: 0 }} aria-hidden />
            <Box>
              <Typography variant="body2" fontWeight={600}>
                <StatusChip status={e.status} size="small" sx={{ mr: 1 }} />
                {fmtDateTime(e.at)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {e.actorRole ? e.actorRole.replace(/_/g, ' ').toLowerCase() : ''}
                {e.note ? ` · ${e.note}` : ''}
              </Typography>
            </Box>
          </Box>
        ))}
      </Box>

      <ConfirmationDialog
        open={action === 'cancel'}
        title={t('orderDetail.cancelTitle', { number: order.orderNumber })}
        body={t('orderDetail.cancelBody')}
        destructive
        confirmLabel={t('orderDetail.cancel')}
        requireReason={{ label: t('common.reason'), minLength: 3 }}
        loading={busy}
        onClose={() => setAction(null)}
        onConfirm={(reason) => void run(() => cancel({ id: order.id, reason: reason! }).unwrap(), t('orderDetail.cancelled'))}
      />
      <ConfirmationDialog
        open={action === 'reassign'}
        title={t('orderDetail.reassignTitle')}
        body={
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <span>{t('orderDetail.reassignBody')}</span>
            <TextField select size="small" label={t('orderDetail.rider')} value={partnerId} onChange={(e) => setPartnerId(e.target.value)} disabled={riders.isLoading}>
              <MenuItem value="">{t('orderDetail.nextAvailable')}</MenuItem>
              {(riders.data ?? [])
                .filter((r) => r.activeAssignments === 0)
                .map((r) => (
                  <MenuItem key={r.userId} value={r.userId}>
                    {r.fullName} · {r.vehicleNumber}
                  </MenuItem>
                ))}
            </TextField>
          </Stack>
        }
        confirmLabel={t('orderDetail.reassign')}
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={busy}
        onClose={() => setAction(null)}
        onConfirm={(reason) =>
          void run(
            async () => {
              const r = await reassign({ id: order.id, partnerId: partnerId || undefined, reason: reason! }).unwrap();
              if (!r.offered) toast(t('orderDetail.noRiderFree'), 'warning');
            },
            t('orderDetail.reassigned'),
          )
        }
      />
      <ConfirmationDialog
        open={action === 'reverse'}
        title={t('orderDetail.reverseTitle')}
        body={
          <Stack spacing={1.5} sx={{ mt: 1 }}>
            <span>{t('orderDetail.reverseBody')}</span>
            <TextField select size="small" label={t('orderDetail.newStatus')} value={newStatus} onChange={(e) => setNewStatus(e.target.value as typeof newStatus)}>
              {(['AWAITING_VERIFICATION', 'DISPUTED', 'FAILED'] as const).map((s) => (
                <MenuItem key={s} value={s}>
                  <StatusChip status={s} />
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        }
        destructive
        confirmLabel={t('orderDetail.reverse')}
        requireReason={{ label: t('common.reason'), minLength: 10 }}
        loading={busy}
        onClose={() => setAction(null)}
        onConfirm={(reason) =>
          void run(() => reverse({ id: order.id, reason: reason!, newStatus, idempotencyKey: crypto.randomUUID() }).unwrap(), t('orderDetail.reversed'))
        }
      />
      <ConfirmationDialog
        open={action === 'dispute'}
        title={t('orderDetail.disputeTitle')}
        body={t('orderDetail.disputeBody')}
        confirmLabel={t('orderDetail.dispute')}
        requireReason={{ label: t('common.reason'), minLength: 10 }}
        loading={busy}
        onClose={() => setAction(null)}
        onConfirm={(reason) => void run(() => dispute({ id: order.id, reason: reason!, idempotencyKey: crypto.randomUUID() }).unwrap(), t('orderDetail.disputed'))}
      />
    </Box>
  );
}

/** Right-hand drawer (full width on phones) with the full order: timeline, items, totals, payment ledger, rider, actions. */
export function OrderDetailDrawer({ orderId, onClose }: { orderId: string | undefined; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const { data, isLoading, error, refetch } = useCoreOrderDetailQuery(orderId!, { skip: !orderId });
  return (
    <Drawer anchor="right" open={!!orderId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 } } } }}>
      <Box sx={{ p: 2 }} role="region" aria-label={t('orderDetail.title')}>
        <Box className="mb-2 flex items-center justify-between gap-2">
          <Typography variant="h4" component="h2">
            {data?.orderNumber ?? t('orderDetail.title')}
          </Typography>
          <IconButton onClick={onClose} aria-label={t('common.cancel')}>
            <CloseIcon />
          </IconButton>
        </Box>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading || !data ? (
          <LoadingSkeleton variant="detail" />
        ) : (
          <Detail order={data} onDone={() => void refetch()} />
        )}
      </Box>
    </Drawer>
  );
}
