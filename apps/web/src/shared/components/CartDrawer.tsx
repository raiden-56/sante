import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  Drawer,
  IconButton,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import CloseIcon from '@mui/icons-material/Close';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { AnimatePresence, motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { formatINR, type CartDTO, type CartItemDTO } from '@santhe/shared';
import { ProductImage } from './ProductImage';
import { PriceBreakdown, pricingToBreakdown } from './PriceBreakdown';
import { localName } from './ProductCard';
import { EmptyState, ErrorState, LoadingSkeleton } from './Feedback';

const MotionBox = motion.create(Box);

/** Callbacks a cart view needs; the customer feature wires them to the cart API. */
export interface CartActions {
  /** Set the line quantity (0 removes it). */
  onSetQuantity: (cart: CartDTO, item: CartItemDTO, quantity: number) => void;
  onToggleSaved: (item: CartItemDTO, savedForLater: boolean) => void;
  onRemove: (item: CartItemDTO) => void;
  /** Apply (`code`) or remove (`null`) a coupon. Reject with an Error to show its message. */
  onApplyCoupon: (cart: CartDTO, code: string | null) => Promise<void>;
  /** Start checkout for this one source's cart. */
  onCheckout: (cart: CartDTO) => void;
  /** True while any cart mutation is in flight. */
  busy?: boolean;
}

export interface CartSourceCardProps extends CartActions {
  cart: CartDTO;
  /** Drawer variant: hides the detailed bill, keeps nudges and the total. */
  compact?: boolean;
}

function Stepper({ value, max, onChange, disabled, label }: { value: number; max: number; onChange: (v: number) => void; disabled?: boolean; label: string }) {
  const { t } = useTranslation('customer');
  return (
    <Box
      role="group"
      aria-label={label}
      sx={{ display: 'inline-flex', alignItems: 'center', border: 1.5, borderColor: 'primary.main', borderRadius: '4px', height: 32, color: 'primary.main' }}
    >
      <IconButton size="small" onClick={() => onChange(value - 1)} disabled={disabled} aria-label={t('product.decrease')} sx={{ color: 'inherit', width: 30 }}>
        <RemoveIcon fontSize="small" />
      </IconButton>
      <Typography fontWeight={700} sx={{ minWidth: 18, textAlign: 'center' }} aria-live="polite">
        {value}
      </Typography>
      <IconButton size="small" onClick={() => onChange(value + 1)} disabled={disabled || value >= max} aria-label={t('product.increase')} sx={{ color: 'inherit', width: 30 }}>
        <AddIcon fontSize="small" />
      </IconButton>
    </Box>
  );
}

function CouponBox({ cart, onApplyCoupon, busy }: Pick<CartSourceCardProps, 'cart' | 'onApplyCoupon' | 'busy'>) {
  const { t } = useTranslation('customer');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const applied = cart.pricing?.couponCode ?? cart.couponCode;
  const couponError = cart.couponCode && cart.pricing?.couponError ? cart.pricing.couponError : null;

  const run = async (value: string | null) => {
    setPending(true);
    setError(null);
    try {
      await onApplyCoupon(cart, value);
      setCode('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPending(false);
    }
  };

  if (applied && !couponError) {
    return (
      <Box className="flex items-center justify-between gap-2">
        <Chip icon={<LocalOfferOutlinedIcon />} color="success" variant="outlined" label={t('cart.couponApplied', { code: applied })} />
        <Button size="small" onClick={() => void run(null)} disabled={pending || busy}>
          {t('cart.removeCoupon')}
        </Button>
      </Box>
    );
  }
  return (
    <Box
      component="form"
      onSubmit={(e) => {
        e.preventDefault();
        if (code.trim()) void run(code.trim().toUpperCase());
      }}
      className="flex items-start gap-1.5"
    >
      <TextField
        size="small"
        value={code}
        onChange={(e) => setCode(e.target.value.toUpperCase())}
        placeholder={t('cart.couponPlaceholder')}
        error={!!(error ?? couponError)}
        helperText={error ?? couponError ?? undefined}
        slotProps={{ htmlInput: { 'aria-label': t('cart.coupon'), maxLength: 30, autoCapitalize: 'characters' } }}
      />
      <Button type="submit" variant="outlined" disabled={!code.trim() || pending || busy} sx={{ minHeight: 40 }}>
        {t('cart.apply')}
      </Button>
    </Box>
  );
}

/**
 * One fulfilment source's cart: its items, delivery fee/ETA, min-order and free-delivery nudges,
 * coupon, saved-for-later items, problems and its own Checkout button.
 */
export function CartSourceCard({ cart, compact, onSetQuantity, onToggleSaved, onRemove, onApplyCoupon, onCheckout, busy }: CartSourceCardProps) {
  const { t, i18n } = useTranslation('customer');
  const active = cart.items.filter((i) => !i.savedForLater);
  const saved = cart.items.filter((i) => i.savedForLater);
  const p = cart.pricing;
  const isWarehouse = cart.sourceType === 'WAREHOUSE';
  const freeTarget = p ? p.itemsTotalPaise + p.freeDeliveryShortfallPaise : 0;

  const itemRow = (item: CartItemDTO) => {
    const name = localName(item.productName, item.productNameKn, i18n.language);
    return (
      <MotionBox key={item.id} layout className="flex gap-2.5" data-testid="cart-item">
        <ProductImage name={item.productName} src={item.imageUrl} size={52} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" fontWeight={600} sx={{ lineHeight: 1.3 }}>
            {name}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {item.variantLabel}
          </Typography>
          {item.problem && !item.savedForLater && (
            <Typography variant="caption" color="error.main" sx={{ display: 'block' }}>
              {t(`cart.problem.${item.problem}`, { count: item.availableQty })}
            </Typography>
          )}
          <Box className="mt-1 flex flex-wrap gap-x-2">
            <Button size="small" sx={{ p: 0, minHeight: 0, minWidth: 0, fontSize: 12 }} onClick={() => onToggleSaved(item, !item.savedForLater)} disabled={busy}>
              {item.savedForLater ? t('cart.moveToCart') : t('cart.saveForLater')}
            </Button>
            <Button size="small" color="inherit" sx={{ p: 0, minHeight: 0, minWidth: 0, fontSize: 12, color: 'text.secondary' }} onClick={() => onRemove(item)} disabled={busy}>
              {t('cart.remove')}
            </Button>
          </Box>
        </Box>
        <Box className="flex flex-col items-end gap-1">
          {!item.savedForLater && item.problem !== 'UNLISTED' && item.problem !== 'OUT_OF_STOCK' && (
            <Stepper
              value={item.quantity}
              max={Math.max(item.quantity, item.availableQty)}
              onChange={(q) => onSetQuantity(cart, item, q)}
              disabled={busy}
              label={t('product.quantity')}
            />
          )}
          <Box className="text-right">
            <Typography variant="body2" fontWeight={700}>
              {formatINR(item.unitPricePaise * item.quantity)}
            </Typography>
            {item.unitMrpPaise > item.unitPricePaise && (
              <Typography variant="caption" color="text.secondary" sx={{ textDecoration: 'line-through' }}>
                {formatINR(item.unitMrpPaise * item.quantity)}
              </Typography>
            )}
          </Box>
        </Box>
      </MotionBox>
    );
  };

  return (
    <Card component="section" aria-label={t('cart.orderFrom', { source: cart.sourceName })}>
      <CardContent className="flex flex-col gap-2.5">
        <Box className="flex items-start gap-2">
          <Box sx={{ color: 'primary.main', mt: 0.25 }}>{isWarehouse ? <WarehouseOutlinedIcon /> : <StorefrontOutlinedIcon />}</Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography fontWeight={700} sx={{ lineHeight: 1.3 }}>
              {t('cart.orderFrom', { source: cart.sourceName })}
            </Typography>
            <Box className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <Typography variant="caption" color="text.secondary">
                {isWarehouse ? t('cart.warehouse') : t('cart.shop')}
                {cart.distanceKm != null ? ` · ${t('cart.distance', { km: cart.distanceKm.toFixed(1) })}` : ''}
              </Typography>
              {cart.etaMinutes != null && cart.serviceable && (
                <Typography variant="caption" color="primary.main" fontWeight={600} className="inline-flex items-center gap-0.5">
                  <BoltOutlinedIcon sx={{ fontSize: 14 }} />
                  {t('cart.deliveryIn', { min: cart.etaMinutes })}
                </Typography>
              )}
            </Box>
          </Box>
          <Chip size="small" label={t('cart.items', { count: active.reduce((s, i) => s + i.quantity, 0) })} />
        </Box>

        <Divider />
        <Stack spacing={1.5}>
          <AnimatePresence initial={false}>{active.map(itemRow)}</AnimatePresence>
        </Stack>

        {p && p.minOrderShortfallPaise > 0 && active.length > 0 ? (
          <Alert severity="warning" icon={<InfoOutlinedIcon fontSize="small" />} sx={{ py: 0 }}>
            {t('cart.minOrder', { amount: formatINR(p.minOrderShortfallPaise) })}
          </Alert>
        ) : p && p.freeDeliveryShortfallPaise > 0 && p.deliveryFeePaise > 0 ? (
          <Box>
            <Typography variant="caption" color="text.secondary">
              {t('cart.freeDelivery', { amount: formatINR(p.freeDeliveryShortfallPaise) })}
            </Typography>
            <LinearProgress
              variant="determinate"
              value={freeTarget > 0 ? Math.min(100, (p.itemsTotalPaise / freeTarget) * 100) : 0}
              sx={{ height: 6, borderRadius: 1, mt: 0.5 }}
              aria-label={t('cart.freeDelivery', { amount: formatINR(p.freeDeliveryShortfallPaise) })}
            />
          </Box>
        ) : p && p.deliveryFeeWaived ? (
          <Typography variant="caption" color="success.main" fontWeight={600}>
            {t('cart.freeDeliveryUnlocked')}
          </Typography>
        ) : null}

        {active.length > 0 && <CouponBox cart={cart} onApplyCoupon={onApplyCoupon} busy={busy} />}

        {!compact && p && active.length > 0 && (
          <>
            <Divider />
            <PriceBreakdown data={pricingToBreakdown(p)} />
          </>
        )}
        {!p && active.length > 0 && (
          <Typography variant="caption" color="text.secondary">
            {t('cart.priceOnCheckout')}
          </Typography>
        )}

        {cart.blockingReason && active.length > 0 && (
          <Alert severity={cart.serviceable ? 'warning' : 'error'} sx={{ py: 0 }}>
            {cart.blockingReason}
          </Alert>
        )}

        {active.length > 0 && (
          <Button
            variant="contained"
            size="large"
            fullWidth
            disabled={!!cart.blockingReason || busy}
            onClick={() => onCheckout(cart)}
            startIcon={<ShoppingBagOutlinedIcon />}
          >
            {p ? t('cart.checkoutAmount', { amount: formatINR(p.totalPaise) }) : t('cart.checkout')}
          </Button>
        )}

        {saved.length > 0 && (
          <Box>
            <Typography variant="body2" fontWeight={700} sx={{ mb: 1 }}>
              {t('cart.savedForLater')}
            </Typography>
            <Stack spacing={1.5}>{saved.map(itemRow)}</Stack>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

export interface CartDrawerProps extends CartActions {
  open: boolean;
  onClose: () => void;
  carts: CartDTO[] | undefined;
  isLoading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Anonymous visitors see a sign-in prompt instead of a cart. */
  signedIn: boolean;
  onSignIn: () => void;
  onViewCart: () => void;
  onStartShopping: () => void;
}

/**
 * Slide-in cart: one card per fulfilment source, with the note that different sources become
 * separate orders with separate delivery charges.
 */
export function CartDrawer({ open, onClose, carts, isLoading, error, onRetry, signedIn, onSignIn, onViewCart, onStartShopping, ...actions }: CartDrawerProps) {
  const { t } = useTranslation('customer');
  const nonEmpty = (carts ?? []).filter((c) => c.items.length > 0);
  const multiple = nonEmpty.filter((c) => c.items.some((i) => !i.savedForLater)).length > 1;

  return (
    <Drawer
      anchor="right"
      open={open}
      onClose={onClose}
      slotProps={{ paper: { sx: { width: { xs: '100%', sm: 440 }, bgcolor: 'background.default' } } }}
      aria-labelledby="cart-drawer-title"
    >
      <Box className="flex items-center justify-between px-4 py-3" sx={{ bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
        <Typography id="cart-drawer-title" variant="h3" component="h2">
          {t('cart.title')}
        </Typography>
        <IconButton onClick={onClose} aria-label={t('actions.close', { ns: 'common' })}>
          <CloseIcon />
        </IconButton>
      </Box>
      <Box className="flex flex-1 flex-col gap-3 overflow-y-auto p-3 safe-bottom">
        {!signedIn ? (
          <EmptyState
            title={t('cart.signInTitle')}
            body={t('cart.signInBody')}
            action={
              <Button variant="contained" onClick={onSignIn}>
                {t('nav.signIn')}
              </Button>
            }
          />
        ) : isLoading ? (
          <LoadingSkeleton count={3} />
        ) : error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : nonEmpty.length === 0 ? (
          <EmptyState
            title={t('cart.empty')}
            body={t('cart.emptyBody')}
            icon={<ShoppingBagOutlinedIcon fontSize="inherit" />}
            action={
              <Button variant="contained" onClick={onStartShopping}>
                {t('cart.startShopping')}
              </Button>
            }
          />
        ) : (
          <>
            {multiple && (
              <Alert severity="info" icon={<InfoOutlinedIcon fontSize="small" />}>
                {t('cart.separateOrders')}
              </Alert>
            )}
            {nonEmpty.map((c) => (
              <CartSourceCard key={c.id} cart={c} compact {...actions} />
            ))}
            <Button variant="text" onClick={onViewCart}>
              {t('cart.viewFullCart')}
            </Button>
          </>
        )}
      </Box>
    </Drawer>
  );
}
