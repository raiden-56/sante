import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import TwoWheelerIcon from '@mui/icons-material/TwoWheeler';
import { useTranslation } from 'react-i18next';
import { formatINR, type OrderDetailDTO, type OrderStatus } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { Money } from '@/shared/components/Money';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useOrderRoom } from '@/shared/hooks/useSocket';
import {
  useRetailerInventoryQuery,
  useRetailerMarkItemsMutation,
  useRetailerOrderQuery,
  useRetailerRequestRiderMutation,
  useRetailerTransitionMutation,
} from '../api';
import { useCurrentShop } from '../hooks/useCurrentShop';
import { canConfirmPayment, PREP_TIME_CHIPS } from '../utils';
import { PaymentConfirmDialog } from './PaymentConfirmDialog';

const EDITABLE: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING'];

/** Order detail with every store-side action. */
export function OrderDrawer({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  return (
    <Drawer anchor="right" open={!!orderId} onClose={onClose} slotProps={{ paper: { sx: { width: { xs: '100%', sm: 480 } } } }}>
      <Box className="flex items-center justify-between gap-2 px-4 py-3" sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h4">{t('orderDetail.title')}</Typography>
        <IconButton onClick={onClose} aria-label={t('common.close')}>
          <CloseIcon />
        </IconButton>
      </Box>
      {orderId && <OrderDetailBody orderId={orderId} />}
    </Drawer>
  );
}

function OrderDetailBody({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation('retailer');
  const toast = useToast();
  const { data: order, isLoading, error, refetch } = useRetailerOrderQuery(orderId);
  useOrderRoom(orderId);
  const [transition, transitionState] = useRetailerTransitionMutation();
  const [requestRider, riderState] = useRetailerRequestRiderMutation();
  const [markItems, markState] = useRetailerMarkItemsMutation();
  const [prep, setPrep] = useState<number>(10);
  const [dialog, setDialog] = useState<'reject' | 'cancel' | 'pay' | null>(null);
  const [replaceFor, setReplaceFor] = useState<string | null>(null);

  useEffect(() => {
    if (order?.prepMinutes) setPrep(order.prepMinutes);
  }, [order?.prepMinutes]);

  if (isLoading) return <Box sx={{ p: 2 }}><LoadingSkeleton variant="detail" /></Box>;
  if (error || !order) return <Box sx={{ p: 2 }}><ErrorState error={error} onRetry={() => void refetch()} title={t('orderDetail.notFound')} /></Box>;

  const can = (s: OrderStatus) => order.allowedTransitions.includes(s);
  const editable = EDITABLE.includes(order.status);
  const busy = transitionState.isLoading || riderState.isLoading || markState.isLoading;

  const move = async (to: OrderStatus, extra: { note?: string; prepMinutes?: number } = {}) => {
    try {
      await transition({ id: order.id, to, ...extra }).unwrap();
      toast(t('orderDetail.transitionDone', { status: t(`status.${to}`, { ns: 'common' }) }), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const setItem = async (orderItemId: string, isUnavailable: boolean, replacementVariantId?: string | null) => {
    try {
      await markItems({ id: order.id, items: [{ orderItemId, isUnavailable, replacementVariantId: replacementVariantId ?? null }] }).unwrap();
      toast(t('orderDetail.itemsUpdated'), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const askRider = async () => {
    try {
      const r = await requestRider(order.id).unwrap();
      toast(r.offered ? t('orderDetail.riderRequested') : t('orderDetail.noRider'), r.offered ? 'success' : 'warning');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const payment = order.payment;
  const showPay = canConfirmPayment(payment, order.status);
  const time = (iso: string) => new Date(iso).toLocaleString(i18n.language === 'kn' ? 'kn-IN' : 'en-IN', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' });

  return (
    <Box sx={{ p: 2, overflowY: 'auto' }}>
      <Box className="flex flex-wrap items-start justify-between gap-2">
        <Box>
          <Typography variant="h3" component="p">
            {order.orderNumber}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {time(order.placedAt)}
            {order.customerName ? ` · ${order.customerName}` : ''}
          </Typography>
        </Box>
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <StatusChip status={order.status} />
          <Chip size="small" variant="outlined" label={order.paymentType === 'COD' ? t('orderDetail.cod') : t('orderDetail.upi')} />
        </Stack>
      </Box>

      {/* Actions */}
      <Stack spacing={1.5} sx={{ mt: 2 }}>
        {order.status === 'PLACED' && can('ACCEPTED') && (
          <Box>
            <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
              {t('orderDetail.prepTime')}
            </Typography>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 1.5 }}>
              {PREP_TIME_CHIPS.map((m) => (
                <Chip key={m} label={t('orderDetail.minutes', { count: m })} color={prep === m ? 'primary' : 'default'} variant={prep === m ? 'filled' : 'outlined'} onClick={() => setPrep(m)} sx={{ minWidth: 72, height: 40, fontSize: 15 }} />
              ))}
            </Stack>
            <Box className="grid grid-cols-2 gap-2">
              <Button variant="contained" size="large" disabled={busy} onClick={() => void move('ACCEPTED', { prepMinutes: prep })}>
                {t('orderDetail.accept')}
              </Button>
              {can('REJECTED') && (
                <Button variant="outlined" color="error" size="large" disabled={busy} onClick={() => setDialog('reject')}>
                  {t('orderDetail.reject')}
                </Button>
              )}
            </Box>
          </Box>
        )}
        {order.status === 'ACCEPTED' && can('PREPARING') && (
          <Button variant="contained" size="large" disabled={busy} onClick={() => void move('PREPARING')}>
            {t('orderDetail.startPreparing')}
          </Button>
        )}
        {order.status === 'PREPARING' && can('PACKED') && (
          <Button variant="contained" size="large" disabled={busy} onClick={() => void move('PACKED')}>
            {t('orderDetail.packed')}
          </Button>
        )}
        {order.status === 'PACKED' && !order.rider && (
          <Button variant="outlined" size="large" startIcon={riderState.isLoading ? <CircularProgress size={18} /> : <TwoWheelerIcon />} disabled={busy} onClick={() => void askRider()}>
            {t('orderDetail.requestRider')}
          </Button>
        )}
        {showPay && payment && (
          <Button variant="contained" color="secondary" size="large" onClick={() => setDialog('pay')}>
            {t('orderDetail.confirmPayment', { amount: formatINR(Math.max(0, payment.amountPaise - payment.receivedPaise)) })}
          </Button>
        )}
        {order.status !== 'PLACED' && can('CANCELLED') && (
          <Button color="error" disabled={busy} onClick={() => setDialog('cancel')}>
            {t('orderDetail.cancel')}
          </Button>
        )}
      </Stack>

      {payment && (
        <Box className="mt-3 flex flex-wrap items-center justify-between gap-2" sx={{ p: 1.5, borderRadius: 1, bgcolor: 'action.hover' }}>
          <Typography variant="body2">{t('orderDetail.payment')}</Typography>
          <Box className="flex items-center gap-2">
            {payment.receivedPaise > 0 && (
              <Typography variant="caption" color="text.secondary">
                {t('orderDetail.receivedOf', { received: formatINR(payment.receivedPaise), total: formatINR(payment.amountPaise) })}
              </Typography>
            )}
            <StatusChip status={payment.status} />
          </Box>
          {payment.customerReference && (
            <Typography variant="caption" color="text.secondary" sx={{ width: '100%' }}>
              {t('orderDetail.customerRef', { ref: payment.customerReference })}
            </Typography>
          )}
        </Box>
      )}

      {order.rider && (
        <Box className="mt-3 flex items-center gap-2" sx={{ p: 1.5, borderRadius: 1, border: 1, borderColor: 'divider' }}>
          <TwoWheelerIcon color="primary" />
          <Box>
            <Typography fontWeight={600}>{order.rider.name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {order.rider.vehicleNumber}
              {order.rider.phone ? ` · ${order.rider.phone}` : ''}
            </Typography>
          </Box>
        </Box>
      )}

      <Divider sx={{ my: 2 }} />
      <Typography variant="h5" gutterBottom>
        {t('orderDetail.items', { count: order.items.length })}
      </Typography>
      <Stack divider={<Divider flexItem />}>
        {order.items.map((i) => (
          <Box key={i.id} sx={{ py: 1.25, opacity: i.isUnavailable ? 0.6 : 1 }}>
            <Box className="flex items-start justify-between gap-2">
              <Box sx={{ minWidth: 0 }}>
                <Typography fontWeight={600} sx={{ textDecoration: i.isUnavailable ? 'line-through' : 'none', wordBreak: 'break-word' }}>
                  {i.quantity} × {i.productName}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {i.variantLabel} · {formatINR(i.unitPricePaise)}
                </Typography>
                {i.isUnavailable && (
                  <Chip size="small" color="warning" variant="outlined" label={t('orderDetail.unavailable')} sx={{ ml: 1 }} />
                )}
              </Box>
              <Money paise={i.lineTotalPaise} />
            </Box>
            {editable && (
              <Box className="mt-1 flex flex-wrap gap-1">
                <Button size="small" disabled={busy} onClick={() => void setItem(i.id, !i.isUnavailable)}>
                  {i.isUnavailable ? t('orderDetail.markAvailable') : t('orderDetail.markUnavailable')}
                </Button>
                <Button size="small" disabled={busy} onClick={() => setReplaceFor(i.id)}>
                  {t('orderDetail.replace')}
                </Button>
              </Box>
            )}
          </Box>
        ))}
      </Stack>

      <Divider sx={{ my: 2 }} />
      <Stack spacing={0.5}>
        <Line label={t('orderDetail.itemsTotal')} value={formatINR(order.itemsTotalPaise)} />
        {order.couponDiscountPaise > 0 && <Line label={t('orderDetail.discount', { code: order.couponCode ?? '' })} value={`− ${formatINR(order.couponDiscountPaise)}`} />}
        <Line label={t('orderDetail.delivery')} value={formatINR(order.deliveryFeePaise + order.handlingFeePaise)} />
        <Line label={t('orderDetail.total')} value={formatINR(order.totalPaise)} bold />
        {order.commissionPaise != null && <Line label={t('orderDetail.commission')} value={formatINR(order.commissionPaise)} muted />}
      </Stack>

      <Divider sx={{ my: 2 }} />
      <Typography variant="h5" gutterBottom>
        {t('orderDetail.address')}
      </Typography>
      <Typography variant="body2">
        {[order.address.line1, order.address.landmark, order.address.city, order.address.pincode].filter(Boolean).join(', ')}
      </Typography>
      {order.contactPhone && (
        <Typography variant="body2" color="text.secondary">
          {order.contactPhone}
        </Typography>
      )}
      {order.deliveryInstructions && (
        <Alert severity="info" sx={{ mt: 1 }}>
          {order.deliveryInstructions}
        </Alert>
      )}
      {order.cancelReason && (
        <Alert severity="error" sx={{ mt: 1 }}>
          {order.cancelReason}
        </Alert>
      )}

      <Divider sx={{ my: 2 }} />
      <Typography variant="h5" gutterBottom>
        {t('orderDetail.timeline')}
      </Typography>
      <Stack spacing={0.75}>
        {order.timeline.map((e, idx) => (
          <Box key={idx} className="flex justify-between gap-2">
            <Typography variant="body2">
              {t(`status.${e.status}`, { ns: 'common' })}
              {e.note ? ` – ${e.note}` : ''}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              {time(e.at)}
            </Typography>
          </Box>
        ))}
      </Stack>

      <ConfirmationDialog
        open={dialog === 'reject'}
        title={t('orderDetail.rejectTitle')}
        body={t('orderDetail.rejectBody')}
        destructive
        confirmLabel={t('orderDetail.reject')}
        requireReason={{ label: t('orderDetail.reason'), minLength: 3 }}
        loading={transitionState.isLoading}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => void move('REJECTED', { note: reason }).then(() => setDialog(null))}
      />
      <ConfirmationDialog
        open={dialog === 'cancel'}
        title={t('orderDetail.cancelTitle')}
        body={t('orderDetail.cancelBody')}
        destructive
        confirmLabel={t('orderDetail.cancel')}
        requireReason={{ label: t('orderDetail.reason'), minLength: 3 }}
        loading={transitionState.isLoading}
        onClose={() => setDialog(null)}
        onConfirm={(reason) => void move('CANCELLED', { note: reason }).then(() => setDialog(null))}
      />
      {payment && (
        <PaymentConfirmDialog
          open={dialog === 'pay'}
          onClose={() => setDialog(null)}
          orderId={order.id}
          orderNumber={order.orderNumber}
          amountPaise={payment.amountPaise}
          receivedPaise={payment.receivedPaise}
          customerReference={payment.customerReference}
        />
      )}
      <ReplacementDialog
        order={order}
        itemId={replaceFor}
        onClose={() => setReplaceFor(null)}
        onPick={(variantId) => {
          const id = replaceFor;
          setReplaceFor(null);
          if (id) void setItem(id, true, variantId);
        }}
      />
    </Box>
  );
}

function Line({ label, value, bold, muted }: { label: string; value: string; bold?: boolean; muted?: boolean }) {
  return (
    <Box className="flex justify-between gap-2">
      <Typography variant="body2" color={muted ? 'text.secondary' : 'text.primary'} fontWeight={bold ? 700 : 400}>
        {label}
      </Typography>
      <Typography variant="body2" color={muted ? 'text.secondary' : 'text.primary'} fontWeight={bold ? 700 : 500}>
        {value}
      </Typography>
    </Box>
  );
}

/** Pick a replacement from this shop's own listed stock. */
function ReplacementDialog({ order, itemId, onClose, onPick }: { order: OrderDetailDTO; itemId: string | null; onClose: () => void; onPick: (variantId: string) => void }) {
  const { t } = useTranslation('retailer');
  const { shopId } = useCurrentShop();
  const item = order.items.find((i) => i.id === itemId);
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => {
    if (item) setQ(item.productName.split(' ')[0] ?? '');
  }, [item]);
  const { data, isFetching, error } = useRetailerInventoryQuery({ shopId, q: debounced || undefined, filter: 'listed', pageSize: 15 }, { skip: !itemId });
  const options = data?.data.filter((r) => r.variantId !== item?.variantId && r.availableQty > 0) ?? [];

  return (
    <Dialog open={!!itemId} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('orderDetail.replacementTitle', { name: item?.productName ?? '' })}</DialogTitle>
      <DialogContent>
        <TextField autoFocus label={t('orderDetail.replacementSearch')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ mt: 1 }} />
        {isFetching && <LoadingSkeleton count={2} />}
        {error && <ErrorState error={error} />}
        {!isFetching && options.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            {t('orderDetail.noReplacement')}
          </Typography>
        )}
        <List dense>
          {options.map((o) => (
            <ListItemButton key={o.variantId} onClick={() => onPick(o.variantId)}>
              <ListItemText primary={o.productName} secondary={`${o.variantLabel} · ${formatINR(o.pricePaise)} · ${t('inventory.availableN', { count: o.availableQty })}`} />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
      </DialogActions>
    </Dialog>
  );
}
