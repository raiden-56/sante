import { useCallback, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Container,
  Divider,
  Pagination,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import HelpOutlineOutlinedIcon from '@mui/icons-material/HelpOutlineOutlined';
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import { useTranslation } from 'react-i18next';
import { ACTIVE_ORDER_STATUSES, CUSTOMER_CANCELLABLE, formatINR, type OrderDetailDTO, type OrderSummaryDTO } from '@santhe/shared';
import { setCartOpen, useAppDispatch, useAppSelector } from '@/app/store';
import { API_BASE, errorMessage } from '@/shared/api/baseApi';
import { useOrderRoom } from '@/shared/hooks/useSocket';
import { OrderTimeline } from '@/shared/components/OrderTimeline';
import { PaymentQRCard } from '@/shared/components/PaymentQRCard';
import { PriceBreakdown, orderToBreakdown } from '@/shared/components/PriceBreakdown';
import { ProductImage } from '@/shared/components/ProductImage';
import { StatusChip } from '@/shared/components/StatusChip';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import type { LatLngValue } from '@/shared/components/MapPicker';
import {
  useCustomerCancelOrderMutation,
  useCustomerOrderQuery,
  useCustomerOrdersQuery,
  useCustomerPaymentQuery,
  useCustomerReorderMutation,
  useDisputePaymentMutation,
  useReportPaymentMutation,
} from '../api';
import { DeliveryMap, ReviewPrompt } from '../components/OrderExtras';

const dateTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

function useReorder() {
  const { t } = useTranslation('customer');
  const toast = useToast();
  const dispatch = useAppDispatch();
  const [reorder, state] = useCustomerReorderMutation();
  const run = async (orderId: string) => {
    try {
      const { skipped } = await reorder(orderId).unwrap();
      toast(skipped.length ? t('orders.reorderSkipped', { items: skipped.join(', ') }) : t('orders.reordered'), skipped.length ? 'warning' : 'success');
      dispatch(setCartOpen(true));
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return { run, busy: state.isLoading };
}

// ───────────────────────────── Payment ─────────────────────────────

export function PaymentPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('customer');
  const toast = useToast();
  useOrderRoom(id);
  const order = useCustomerOrderQuery(id);
  const payment = useCustomerPaymentQuery(id, { pollingInterval: 30_000, skipPollingIfUnfocused: true });
  const [report, reportState] = useReportPaymentMutation();

  if (order.isLoading || payment.isLoading)
    return (
      <Container maxWidth="sm" sx={{ py: 2 }}>
        <LoadingSkeleton variant="detail" />
      </Container>
    );
  if (order.error || !order.data)
    return (
      <Container maxWidth="sm" sx={{ py: 2 }}>
        {(order.error as { status?: number } | undefined)?.status === 404 ? <EmptyState title={t('order.notFound')} /> : <ErrorState error={order.error} onRetry={order.refetch} />}
      </Container>
    );

  const o = order.data;
  const p = payment.data ?? o.payment;
  return (
    <Container maxWidth="sm" sx={{ py: 2 }} className="flex flex-col gap-3">
      <PageHeader
        title={o.paymentType === 'COD' ? t('payment.codTitle') : t('payment.title')}
        subtitle={`${t('order.title', { number: o.orderNumber })} · ${o.sourceName}`}
        actions={
          <Button component={RouterLink} to={`/orders/${o.id}`}>
            {t('payment.viewOrder')}
          </Button>
        }
      />
      {o.paymentType === 'COD' || !p ? (
        <Card>
          <CardContent>
            <Typography>{t('payment.codBody', { amount: formatINR(o.totalPaise) })}</Typography>
          </CardContent>
        </Card>
      ) : (
        <PaymentQRCard
          payment={p}
          reporting={reportState.isLoading}
          onReportPaid={async (transactionRef) => {
            try {
              await report({ orderId: o.id, transactionRef }).unwrap();
              toast(t('payment.reported'), 'success');
            } catch (e) {
              toast(errorMessage(e), 'error');
            }
          }}
        />
      )}
      {['CANCELLED', 'REJECTED'].includes(o.status) && <Alert severity="error">{t('order.cancelled')}</Alert>}
    </Container>
  );
}

// ───────────────────────────── Orders list ─────────────────────────────

type Scope = 'active' | 'completed' | 'cancelled';
const SCOPES: Scope[] = ['active', 'completed', 'cancelled'];

function OrderCard({ o, onReorder, reorderBusy }: { o: OrderSummaryDTO; onReorder: () => void; reorderBusy: boolean }) {
  const { t } = useTranslation('customer');
  const active = ACTIVE_ORDER_STATUSES.includes(o.status);
  return (
    <Card>
      <CardActionArea component={RouterLink} to={`/orders/${o.id}`} sx={{ p: 1.75 }}>
        <Box className="flex items-start justify-between gap-2">
          <Box sx={{ minWidth: 0 }}>
            <Typography fontWeight={700} noWrap>
              {o.sourceName}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {o.orderNumber} · {t('orders.placedOn', { date: dateTime(o.placedAt) })}
            </Typography>
          </Box>
          <StatusChip status={o.status} />
        </Box>
        {active && (
          <Box sx={{ mt: 1.25 }}>
            <OrderTimeline status={o.status} timeline={[]} compact />
          </Box>
        )}
        <Box className="mt-1.5 flex items-center justify-between">
          <Typography variant="body2" color="text.secondary">
            {t('orders.items', { count: o.itemCount })} · {o.paymentType === 'COD' ? t('checkout.cod') : 'UPI'}
          </Typography>
          <Typography fontWeight={700}>{formatINR(o.totalPaise)}</Typography>
        </Box>
      </CardActionArea>
      {(!active || (o.paymentType === 'UPI_QR' && ['PENDING', 'FAILED'].includes(o.paymentStatus))) && (
        <>
          <Divider />
          <Box className="flex justify-end gap-1 px-2 py-1">
            {o.paymentType === 'UPI_QR' && ['PENDING', 'FAILED'].includes(o.paymentStatus) && active && (
              <Button size="small" component={RouterLink} to={`/orders/${o.id}/pay`}>
                {t('order.payNow')}
              </Button>
            )}
            {!active && (
              <Button size="small" startIcon={<ReplayOutlinedIcon />} onClick={onReorder} disabled={reorderBusy}>
                {t('orders.reorder')}
              </Button>
            )}
          </Box>
        </>
      )}
    </Card>
  );
}

export function OrdersPage() {
  const { t } = useTranslation('customer');
  const [params, setParams] = useSearchParams();
  const scope: Scope = SCOPES.includes(params.get('tab') as Scope) ? (params.get('tab') as Scope) : 'active';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const { data, isLoading, isFetching, error, refetch } = useCustomerOrdersQuery({ scope, page });
  const reorder = useReorder();

  return (
    <Container maxWidth="md" sx={{ py: 2 }}>
      <PageHeader title={t('orders.title')} />
      <Tabs value={scope} onChange={(_, v: Scope) => setParams({ tab: v }, { replace: true })} variant="fullWidth" sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        {SCOPES.map((s) => (
          <Tab key={s} value={s} label={t(`orders.tabs.${s}`)} />
        ))}
      </Tabs>
      {isLoading ? (
        <LoadingSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data?.data.length ? (
        <EmptyState
          title={t('orders.empty')}
          body={t('orders.emptyBody')}
          icon={<ReceiptLongOutlinedIcon fontSize="inherit" />}
          action={
            <Button component={RouterLink} to="/" variant="contained">
              {t('cart.startShopping')}
            </Button>
          }
        />
      ) : (
        <Stack spacing={1.5} sx={{ opacity: isFetching ? 0.7 : 1 }}>
          {data.data.map((o) => (
            <OrderCard key={o.id} o={o} onReorder={() => void reorder.run(o.id)} reorderBusy={reorder.busy} />
          ))}
          {data.meta.totalPages > 1 && (
            <Box className="flex justify-center pt-2">
              <Pagination count={data.meta.totalPages} page={page} onChange={(_, p) => setParams({ tab: scope, page: String(p) })} color="primary" />
            </Box>
          )}
        </Stack>
      )}
    </Container>
  );
}

// ───────────────────────────── Order detail & tracking ─────────────────────────────

async function openInvoice(orderId: string, token: string | null) {
  // Open the window synchronously (popup blockers), then load the authenticated HTML into it.
  const win = window.open('', '_blank');
  const res = await fetch(`${API_BASE}/orders/${orderId}/invoice`, { headers: token ? { Authorization: `Bearer ${token}` } : undefined, credentials: 'include' });
  if (!res.ok) {
    win?.close();
    throw new Error(`HTTP ${res.status}`);
  }
  const url = URL.createObjectURL(new Blob([await res.text()], { type: 'text/html' }));
  if (win) win.location.href = url;
  else window.location.href = url;
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function OrderBody({ o }: { o: OrderDetailDTO }) {
  const { t } = useTranslation('customer');
  const toast = useToast();
  const navigate = useNavigate();
  const token = useAppSelector((s) => s.auth.accessToken);
  const [riderPos, setRiderPos] = useState<LatLngValue | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  const [cancel, cancelState] = useCustomerCancelOrderMutation();
  const [dispute, disputeState] = useDisputePaymentMutation();
  const reorder = useReorder();
  const onRiderLocation = useCallback((p: { lat: number; lng: number }) => setRiderPos({ lat: p.lat, lng: p.lng }), []);
  useOrderRoom(o.id, onRiderLocation);

  const active = ACTIVE_ORDER_STATUSES.includes(o.status);
  const canCancel = CUSTOMER_CANCELLABLE.includes(o.status) && o.allowedTransitions.includes('CANCELLED');
  const rider = o.rider;
  const riderLive = riderPos ?? (rider?.lat != null && rider.lng != null ? { lat: rider.lat, lng: rider.lng } : null);
  const showMap = ['RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'].includes(o.status);
  const payment = o.payment;
  const canDispute = !!payment && !['DISPUTED', 'REFUNDED'].includes(payment.status) && payment.type === 'UPI_QR';

  return (
    <Box className="grid gap-4 md:grid-cols-[1fr_360px]">
      <Stack spacing={2}>
        <Card>
          <CardContent>
            <Box className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <Typography variant="h3" component="h2">
                {t('order.status')}
              </Typography>
              <StatusChip status={o.status} />
            </Box>
            {active && o.etaMinutes > 0 && (
              <Alert severity="info" icon={<TwoWheelerOutlinedIcon />} sx={{ mb: 2 }}>
                {t('order.eta', { min: o.etaMinutes })}
              </Alert>
            )}
            {o.cancelReason && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {t('order.cancelledReason', { reason: o.cancelReason })}
              </Alert>
            )}
            <OrderTimeline status={o.status} timeline={o.timeline} />
          </CardContent>
        </Card>

        {o.deliveryOtp && (
          <Card sx={{ borderColor: 'secondary.main', borderWidth: 2 }}>
            <CardContent className="flex items-center gap-3">
              <KeyOutlinedIcon color="secondary" fontSize="large" />
              <Box>
                <Typography variant="body2" fontWeight={600}>
                  {t('order.otp')}
                </Typography>
                <Typography fontSize={32} fontWeight={800} letterSpacing="0.3em" aria-live="polite">
                  {o.deliveryOtp}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('order.otpHint')}
                </Typography>
              </Box>
            </CardContent>
          </Card>
        )}

        {rider && active && (
          <Card>
            <CardContent className="flex flex-col gap-2">
              <Box className="flex items-center justify-between gap-2">
                <Box>
                  <Typography variant="caption" color="text.secondary">
                    {t('order.rider')}
                  </Typography>
                  <Typography fontWeight={700}>{rider.name}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {rider.vehicleNumber}
                  </Typography>
                </Box>
                {rider.phone && (
                  <Button variant="contained" startIcon={<CallOutlinedIcon />} href={`tel:${rider.phone}`}>
                    {t('order.callRider')}
                  </Button>
                )}
              </Box>
              {showMap && (
                <>
                  <Typography variant="body2" fontWeight={600}>
                    {t('order.map')}
                  </Typography>
                  <DeliveryMap
                    store={{ lat: o.source.lat, lng: o.source.lng }}
                    home={{ lat: o.address.lat, lng: o.address.lng }}
                    rider={riderLive}
                    labels={{ store: o.source.name, home: t('order.you'), rider: rider.name }}
                  />
                </>
              )}
            </CardContent>
          </Card>
        )}

        {o.status === 'DELIVERED' && <ReviewPrompt orderId={o.id} />}

        <Card>
          <CardContent>
            <Typography variant="h3" component="h2" sx={{ mb: 1.5 }}>
              {t('order.items')}
            </Typography>
            <Stack spacing={1.25}>
              {o.items.map((i) => (
                <Box key={i.id} className="flex items-center gap-2" sx={{ opacity: i.isUnavailable ? 0.55 : 1 }}>
                  <ProductImage name={i.productName} src={i.imageUrl} size={44} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={600}>
                      {i.productName}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {i.variantLabel} · {i.quantity} × {formatINR(i.unitPricePaise)}
                    </Typography>
                    {i.isUnavailable && <Chip size="small" color="warning" variant="outlined" label={t('order.unavailableItem')} sx={{ ml: 1, height: 20 }} />}
                  </Box>
                  <Typography variant="body2" fontWeight={700} sx={{ textDecoration: i.isUnavailable ? 'line-through' : 'none' }}>
                    {formatINR(i.lineTotalPaise)}
                  </Typography>
                </Box>
              ))}
            </Stack>
          </CardContent>
        </Card>
      </Stack>

      <Stack spacing={2}>
        <Card>
          <CardContent className="flex flex-col gap-1.5">
            <Typography variant="caption" color="text.secondary">
              {t('order.from')}
            </Typography>
            <Typography fontWeight={700}>{o.source.name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {o.source.addressLine}
            </Typography>
            {o.source.phone && active && (
              <Button size="small" startIcon={<CallOutlinedIcon />} href={`tel:${o.source.phone}`} sx={{ alignSelf: 'flex-start' }}>
                {t('order.callStore')}
              </Button>
            )}
            <Divider sx={{ my: 1 }} />
            <Typography variant="caption" color="text.secondary">
              {t('order.address')}
            </Typography>
            <Typography fontWeight={700}>{o.address.label}</Typography>
            <Typography variant="body2" color="text.secondary">
              {[o.address.line1, o.address.line2, o.address.landmark, `${o.address.city} ${o.address.pincode}`].filter(Boolean).join(', ')}
            </Typography>
            {o.deliveryInstructions && (
              <Typography variant="body2" sx={{ fontStyle: 'italic' }}>
                “{o.deliveryInstructions}”
              </Typography>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-2">
            <PriceBreakdown data={orderToBreakdown(o)} />
            <Divider />
            <Box className="flex items-center justify-between">
              <Typography variant="body2" fontWeight={600}>
                {t('order.payment')}: {o.paymentType === 'COD' ? t('checkout.cod') : 'UPI'}
              </Typography>
              <StatusChip status={o.paymentStatus} />
            </Box>
            {o.paymentType === 'UPI_QR' && active && ['PENDING', 'FAILED', 'AWAITING_VERIFICATION'].includes(o.paymentStatus) && (
              <Button variant={o.paymentStatus === 'AWAITING_VERIFICATION' ? 'outlined' : 'contained'} component={RouterLink} to={`/orders/${o.id}/pay`}>
                {t('order.payNow')}
              </Button>
            )}
            {canDispute && (
              <Button size="small" color="warning" onClick={() => setDisputeOpen(true)} sx={{ alignSelf: 'flex-start' }}>
                {t('order.dispute')}
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-1">
            <Button
              startIcon={<ReceiptLongOutlinedIcon />}
              sx={{ justifyContent: 'flex-start' }}
              onClick={() => void openInvoice(o.id, token).catch(() => toast(t('order.invoiceError'), 'error'))}
            >
              {t('order.invoice')}
            </Button>
            <Button startIcon={<HelpOutlineOutlinedIcon />} sx={{ justifyContent: 'flex-start' }} onClick={() => navigate(`/support/new?orderId=${o.id}`)}>
              {t('order.help')}
            </Button>
            {!active && (
              <Button startIcon={<ReplayOutlinedIcon />} sx={{ justifyContent: 'flex-start' }} onClick={() => void reorder.run(o.id)} disabled={reorder.busy}>
                {t('orders.reorder')}
              </Button>
            )}
            {canCancel && (
              <Button color="error" sx={{ justifyContent: 'flex-start' }} onClick={() => setCancelOpen(true)}>
                {t('order.cancel')}
              </Button>
            )}
          </CardContent>
        </Card>
      </Stack>

      <ConfirmationDialog
        open={cancelOpen}
        title={t('order.cancelTitle')}
        body={t('order.cancelBody')}
        confirmLabel={t('order.cancel')}
        destructive
        requireReason={{ label: t('order.cancelReason'), minLength: 3 }}
        loading={cancelState.isLoading}
        onClose={() => setCancelOpen(false)}
        onConfirm={async (reason) => {
          try {
            await cancel({ id: o.id, reason: reason ?? '' }).unwrap();
            toast(t('order.cancelled'), 'success');
            setCancelOpen(false);
          } catch (e) {
            toast(errorMessage(e), 'error');
          }
        }}
      />
      <ConfirmationDialog
        open={disputeOpen}
        title={t('order.disputeTitle')}
        requireReason={{ label: t('order.disputeReason'), minLength: 10 }}
        loading={disputeState.isLoading}
        onClose={() => setDisputeOpen(false)}
        onConfirm={async (reason) => {
          try {
            await dispute({ orderId: o.id, reason: reason ?? '', idempotencyKey: crypto.randomUUID() }).unwrap();
            toast(t('order.disputed'), 'success');
            setDisputeOpen(false);
          } catch (e) {
            toast(errorMessage(e), 'error');
          }
        }}
      />
    </Box>
  );
}

export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('customer');
  const { data, isLoading, error, refetch } = useCustomerOrderQuery(id);

  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      {isLoading ? (
        <LoadingSkeleton variant="detail" />
      ) : error || !data ? (
        (error as { status?: number } | undefined)?.status === 404 ? (
          <EmptyState title={t('order.notFound')} action={<Button component={RouterLink} to="/orders">{t('orders.title')}</Button>} />
        ) : (
          <ErrorState error={error} onRetry={refetch} />
        )
      ) : (
        <>
          <PageHeader title={t('order.title', { number: data.orderNumber })} subtitle={`${data.sourceName} · ${t('order.placedAt', { date: dateTime(data.placedAt) })}`} />
          <OrderBody o={data} />
        </>
      )}
    </Container>
  );
}
