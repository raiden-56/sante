import { useCallback, useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardActionArea,
  CardContent,
  CircularProgress,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Radio,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import { useTranslation } from 'react-i18next';
import { formatINR, type CartDTO, type PaymentType } from '@santhe/shared';
import { AddressSelector } from '@/shared/components/AddressSelector';
import { PriceBreakdown, pricingToBreakdown } from '@/shared/components/PriceBreakdown';
import { ProductImage } from '@/shared/components/ProductImage';
import { localName } from '@/shared/components/ProductCard';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { errorCode, errorDetails, errorMessage } from '@/shared/api/baseApi';
import type { SavedAddress } from '@/shared/api/addressApi';
import { useAppSelector } from '@/app/store';
import { useCheckoutMutation, useCustomerCartsQuery } from '../api';

const keyStorage = (cartId: string) => `santhe:checkout-key:${cartId}`;

/** One idempotency key per checkout attempt, kept in sessionStorage until the order succeeds. */
function idempotencyKeyFor(cartId: string): string {
  try {
    const existing = sessionStorage.getItem(keyStorage(cartId));
    if (existing) return existing;
    const key = crypto.randomUUID();
    sessionStorage.setItem(keyStorage(cartId), key);
    return key;
  } catch {
    return crypto.randomUUID();
  }
}

function clearIdempotencyKey(cartId: string) {
  try {
    sessionStorage.removeItem(keyStorage(cartId));
  } catch {
    /* ignore */
  }
}

export function CheckoutPage() {
  const { cartId = '' } = useParams();
  const { t, i18n } = useTranslation('customer');
  const navigate = useNavigate();
  const toast = useToast();
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  const [address, setAddress] = useState<SavedAddress | null>(null);
  const [paymentType, setPaymentType] = useState<Exclude<PaymentType, 'GATEWAY'>>('UPI_QR');
  const [instructions, setInstructions] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [changedCart, setChangedCart] = useState<CartDTO | null>(null);
  const [failure, setFailure] = useState<{ code: string | null; message: string } | null>(null);
  const [checkout, checkoutState] = useCheckoutMutation();

  // Priced for the selected address, exactly as the server will price the order.
  const carts = useCustomerCartsQuery({ addressId: address?.id ?? point?.addressId ?? undefined }, { skip: !address });
  const cart = useMemo(() => carts.data?.find((c) => c.id === cartId), [carts.data, cartId]);
  const onSelect = useCallback((a: SavedAddress) => {
    setAddress(a);
    setFailure(null);
  }, []);

  const place = async (expectedTotalPaise: number) => {
    if (!cart || !address) return;
    setFailure(null);
    try {
      const order = await checkout({
        cartId: cart.id,
        addressId: address.id,
        paymentType,
        deliveryInstructions: instructions.trim() || null,
        idempotencyKey: idempotencyKeyFor(cart.id),
        expectedTotalPaise,
      }).unwrap();
      clearIdempotencyKey(cart.id);
      setConfirmOpen(false);
      setChangedCart(null);
      toast(t('checkout.placed'), 'success');
      navigate(order.paymentType === 'UPI_QR' ? `/orders/${order.id}/pay` : `/orders/${order.id}`, { replace: true });
    } catch (err) {
      setConfirmOpen(false);
      const code = errorCode(err);
      if (code === 'PRICE_CHANGED') {
        const fresh = errorDetails<{ cart?: CartDTO }>(err)?.cart ?? null;
        setChangedCart(fresh);
        void carts.refetch();
        return;
      }
      const messages: Record<string, string> = {
        OUT_OF_STOCK: t('checkout.outOfStock'),
        OUT_OF_SERVICE_AREA: t('checkout.outOfServiceArea'),
        PAYMENT_UNAVAILABLE: t('checkout.paymentUnavailable'),
        COUPON_INVALID: t('checkout.couponInvalid'),
      };
      // Prefer the server's specific message (e.g. COD limit); fall back to our copy.
      setFailure({ code, message: errorMessage(err, code ? messages[code] : undefined) });
      if (code === 'OUT_OF_STOCK' || code === 'CHECKOUT_BLOCKED' || code === 'COUPON_INVALID') void carts.refetch();
    }
  };

  const pricing = cart?.pricing;
  const activeItems = cart?.items.filter((i) => !i.savedForLater) ?? [];
  const blocked = !address ? t('checkout.chooseAddress') : !address.serviceable ? t('checkout.unserviceableAddress') : cart?.blockingReason ?? null;
  const methodLabel = paymentType === 'UPI_QR' ? t('checkout.upi') : t('checkout.cod');

  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      <PageHeader
        title={t('checkout.title')}
        actions={
          <Button component={RouterLink} to="/cart">
            {t('checkout.backToCart')}
          </Button>
        }
      />
      <Box className="grid gap-4 md:grid-cols-[1fr_380px]">
        <Stack spacing={2}>
          <Card>
            <CardContent>
              <Typography variant="h3" component="h2" sx={{ mb: 1.5 }}>
                {t('checkout.address')}
              </Typography>
              <AddressSelector selectedId={address?.id ?? null} onSelect={onSelect} />
            </CardContent>
          </Card>

          {address && (
            <Card>
              <CardContent>
                <Typography variant="h3" component="h2" sx={{ mb: 0.5 }}>
                  {t('checkout.contact')}
                </Typography>
                <Typography fontWeight={600}>
                  {address.contactName} · {address.contactPhone}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('checkout.contactHint')}
                </Typography>
                <TextField
                  sx={{ mt: 2 }}
                  label={t('checkout.instructions')}
                  placeholder={t('checkout.instructionsPlaceholder')}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value.slice(0, 300))}
                  multiline
                  minRows={2}
                  helperText={`${instructions.length}/300`}
                />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent>
              <Typography variant="h3" component="h2" sx={{ mb: 1.5 }}>
                {t('checkout.payment')}
              </Typography>
              <Stack spacing={1} role="radiogroup" aria-label={t('checkout.payment')}>
                {(
                  [
                    ['UPI_QR', <QrCode2OutlinedIcon key="u" />, t('checkout.upi'), t('checkout.upiHint')],
                    ['COD', <PaymentsOutlinedIcon key="c" />, t('checkout.cod'), t('checkout.codHint')],
                  ] as const
                ).map(([value, icon, label, hint]) => (
                  <Card key={value} sx={{ borderColor: paymentType === value ? 'primary.main' : undefined, borderWidth: paymentType === value ? 2 : 1 }}>
                    <CardActionArea onClick={() => setPaymentType(value)} role="radio" aria-checked={paymentType === value} sx={{ p: 1.5 }}>
                      <Box className="flex items-start gap-1.5">
                        <Radio checked={paymentType === value} size="small" tabIndex={-1} sx={{ p: 0.5 }} />
                        <Box sx={{ color: 'primary.main', mt: 0.5 }}>{icon}</Box>
                        <Box>
                          <Typography fontWeight={700}>{label}</Typography>
                          <Typography variant="body2" color="text.secondary">
                            {hint}
                          </Typography>
                        </Box>
                      </Box>
                    </CardActionArea>
                  </Card>
                ))}
              </Stack>
            </CardContent>
          </Card>
        </Stack>

        <Box>
          <Card sx={{ position: { md: 'sticky' }, top: { md: 88 } }}>
            <CardContent className="flex flex-col gap-2">
              <Typography variant="h3" component="h2">
                {t('checkout.summary')}
              </Typography>
              {!address ? (
                <Typography variant="body2" color="text.secondary">
                  {t('checkout.chooseAddress')}
                </Typography>
              ) : carts.isLoading ? (
                <LoadingSkeleton count={3} />
              ) : carts.error ? (
                <ErrorState error={carts.error} onRetry={carts.refetch} />
              ) : !cart || activeItems.length === 0 ? (
                <EmptyState
                  title={t('checkout.notFound')}
                  action={
                    <Button component={RouterLink} to="/cart" variant="outlined">
                      {t('checkout.backToCart')}
                    </Button>
                  }
                />
              ) : (
                <>
                  <Typography variant="body2" color="text.secondary">
                    {t('checkout.from', { source: cart.sourceName })}
                  </Typography>
                  {(carts.data?.filter((c) => c.items.some((i) => !i.savedForLater)).length ?? 0) > 1 && (
                    <Alert severity="info" sx={{ py: 0 }}>
                      {t('checkout.oneSource', { source: cart.sourceName })}
                    </Alert>
                  )}
                  {cart.etaMinutes != null && cart.serviceable && (
                    <Typography variant="body2" color="primary.main" fontWeight={600} className="inline-flex items-center gap-0.5">
                      <BoltOutlinedIcon fontSize="small" /> {t('checkout.eta', { min: cart.etaMinutes })}
                    </Typography>
                  )}
                  <Stack spacing={1} sx={{ my: 1 }}>
                    {activeItems.map((i) => (
                      <Box key={i.id} className="flex items-center gap-2">
                        <ProductImage name={i.productName} src={i.imageUrl} size={36} />
                        <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }} noWrap>
                          {i.quantity} × {localName(i.productName, i.productNameKn, i18n.language)} <span style={{ opacity: 0.7 }}>({i.variantLabel})</span>
                        </Typography>
                        <Typography variant="body2" fontWeight={600}>
                          {formatINR(i.unitPricePaise * i.quantity)}
                        </Typography>
                      </Box>
                    ))}
                  </Stack>
                  {pricing && <PriceBreakdown data={pricingToBreakdown(pricing)} />}
                  {blocked && <Alert severity="warning">{blocked}</Alert>}
                  {failure && (
                    <Alert
                      severity="error"
                      action={
                        failure.code === 'OUT_OF_STOCK' ? (
                          <Button color="inherit" size="small" component={RouterLink} to="/cart">
                            {t('checkout.backToCart')}
                          </Button>
                        ) : undefined
                      }
                    >
                      {failure.message}
                    </Alert>
                  )}
                  <Button
                    variant="contained"
                    size="large"
                    disabled={!!blocked || !pricing || checkoutState.isLoading || carts.isFetching}
                    onClick={() => setConfirmOpen(true)}
                  >
                    {pricing ? t('checkout.placeOrder', { amount: formatINR(pricing.totalPaise) }) : t('checkout.title')}
                  </Button>
                </>
              )}
            </CardContent>
          </Card>
        </Box>
      </Box>

      {/* Final confirmation */}
      <Dialog open={confirmOpen && !!pricing && !!cart && !!address} onClose={checkoutState.isLoading ? undefined : () => setConfirmOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('checkout.confirmTitle')}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            {pricing && cart && address
              ? t('checkout.confirmBody', {
                  amount: formatINR(pricing.totalPaise),
                  source: cart.sourceName,
                  method: methodLabel,
                  address: `${address.label}, ${address.line1}, ${address.city}`,
                })
              : null}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)} disabled={checkoutState.isLoading}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
          <Button
            variant="contained"
            onClick={() => pricing && void place(pricing.totalPaise)}
            disabled={checkoutState.isLoading}
            startIcon={checkoutState.isLoading ? <CircularProgress size={16} color="inherit" /> : undefined}
          >
            {checkoutState.isLoading ? t('checkout.placing') : t('actions.confirm', { ns: 'common' })}
          </Button>
        </DialogActions>
      </Dialog>

      {/* PRICE_CHANGED: show the new bill and ask again */}
      <Dialog open={!!changedCart} onClose={checkoutState.isLoading ? undefined : () => setChangedCart(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('checkout.priceChangedTitle')}</DialogTitle>
        <DialogContent className="flex flex-col gap-2">
          <DialogContentText>{t('checkout.priceChangedBody')}</DialogContentText>
          {changedCart?.pricing && <PriceBreakdown data={pricingToBreakdown(changedCart.pricing)} showTitle={false} />}
          {changedCart?.blockingReason && <Alert severity="warning">{changedCart.blockingReason}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setChangedCart(null)} disabled={checkoutState.isLoading}>
            {t('actions.cancel', { ns: 'common' })}
          </Button>
          <Button
            variant="contained"
            disabled={!changedCart?.pricing || !!changedCart?.blockingReason || checkoutState.isLoading}
            onClick={() => changedCart?.pricing && void place(changedCart.pricing.totalPaise)}
          >
            {changedCart?.pricing ? t('checkout.acceptNewTotal', { amount: formatINR(changedCart.pricing.totalPaise) }) : t('actions.confirm', { ns: 'common' })}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  );
}
