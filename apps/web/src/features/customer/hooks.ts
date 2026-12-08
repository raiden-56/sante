import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { CartDTO, CartItemDTO, FulfilmentSourceType, OfferDTO } from '@santhe/shared';
import { setCartOpen, setDeliveryPoint, useAppDispatch, useAppSelector, type DeliveryPoint } from '@/app/store';
import { errorCode, errorMessage } from '@/shared/api/baseApi';
import { useServiceabilityQuery } from '@/shared/api/addressApi';
import { useToast } from '@/shared/components/Toast';
import { storage } from '@/shared/utils/storage';
import {
  useApplyCartCouponMutation,
  useCustomerCartsQuery,
  useRemoveCartItemMutation,
  useSetCartItemMutation,
  useSetCartItemSavedMutation,
} from './api';
import type { CartPointArgs } from './types';

const round = (v: number) => Math.round(v * 1e4) / 1e4; // ~11 m: stable cache keys

/** The delivery point as catalogue query args (`{}` when none is chosen). */
export function usePointArgs(): { lat?: number; lng?: number } {
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  return useMemo(() => (point ? { lat: round(point.lat), lng: round(point.lng) } : {}), [point]);
}

export function cartPointArgs(point: DeliveryPoint | null): CartPointArgs {
  if (!point) return {};
  if (point.addressId) return { addressId: point.addressId };
  return { lat: round(point.lat), lng: round(point.lng) };
}

/** Serviceability of the chosen delivery point (zone, nearest store, live ETA computed by the API). */
export function useDeliveryPoint() {
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  const query = useServiceabilityQuery(point ? { lat: round(point.lat), lng: round(point.lng) } : { lat: 0, lng: 0 }, { skip: !point });
  return { point, serviceability: point ? query.data : undefined, isFetching: query.isFetching, error: query.error };
}

/** Redirects anonymous users to sign-in and returns false; true when signed in. */
export function useRequireSignIn() {
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const { t } = useTranslation('customer');
  return useCallback(
    (message?: string) => {
      if (signedIn) return true;
      toast(message ?? t('errors.signInRequired'), 'info');
      navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return false;
    },
    [signedIn, navigate, location.pathname, location.search, toast, t],
  );
}

const lineKey = (sourceType: FulfilmentSourceType, sourceId: string, variantId: string) => `${sourceType}:${sourceId}:${variantId}`;

/**
 * Customer cart state + actions. Carts are priced for the chosen delivery point (saved address id
 * when the point is an address, otherwise lat/lng). Mutations write the server's fresh carts straight
 * into the cache, so badges and steppers update without a refetch.
 */
export function useCustomerCart() {
  const { t } = useTranslation('customer');
  const toast = useToast();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  const requireSignIn = useRequireSignIn();
  const args = useMemo(() => cartPointArgs(point), [point]);
  const query = useCustomerCartsQuery(args, { skip: !signedIn });
  const [setItem] = useSetCartItemMutation();
  const [setSaved] = useSetCartItemSavedMutation();
  const [remove] = useRemoveCartItemMutation();
  const [applyCoupon] = useApplyCartCouponMutation();
  const [pending, setPending] = useState<Set<string>>(new Set());

  // A saved address deleted elsewhere: keep the coordinates, drop the stale id.
  useEffect(() => {
    if (point?.addressId && errorCode(query.error) === 'NOT_FOUND') dispatch(setDeliveryPoint({ ...point, addressId: null }));
  }, [query.error, point, dispatch]);

  const lines = useMemo(() => {
    const m = new Map<string, CartItemDTO>();
    for (const c of query.data ?? []) for (const i of c.items) if (!i.savedForLater) m.set(lineKey(c.sourceType, c.sourceId, i.variantId), i);
    return m;
  }, [query.data]);

  const itemCount = useMemo(
    () => (query.data ?? []).reduce((s, c) => s + c.items.filter((i) => !i.savedForLater).reduce((a, i) => a + i.quantity, 0), 0),
    [query.data],
  );

  const track = async (key: string, fn: () => Promise<unknown>) => {
    setPending((p) => new Set(p).add(key));
    try {
      await fn();
      return true;
    } catch (err) {
      toast(errorMessage(err), 'error');
      return false;
    } finally {
      setPending((p) => {
        const n = new Set(p);
        n.delete(key);
        return n;
      });
    }
  };

  const quantityOf = useCallback((o: Pick<OfferDTO, 'sourceType' | 'sourceId' | 'variantId'> | null | undefined) => (o ? lines.get(lineKey(o.sourceType, o.sourceId, o.variantId))?.quantity ?? 0 : 0), [lines]);

  const setOfferQuantity = async (o: Pick<OfferDTO, 'sourceType' | 'sourceId' | 'variantId'>, quantity: number) => {
    if (!requireSignIn(t('product.signInToAdd'))) return false;
    const key = lineKey(o.sourceType, o.sourceId, o.variantId);
    return track(key, () => setItem({ body: { sourceType: o.sourceType, sourceId: o.sourceId, variantId: o.variantId, quantity: Math.max(0, quantity) }, point: args }).unwrap());
  };

  return {
    signedIn,
    args,
    carts: query.data,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
    itemCount,
    quantityOf,
    isPending: (o: Pick<OfferDTO, 'sourceType' | 'sourceId' | 'variantId'> | null | undefined) => (o ? pending.has(lineKey(o.sourceType, o.sourceId, o.variantId)) : false),
    busy: pending.size > 0,
    setOfferQuantity,
    /** Cart-view callbacks for CartSourceCard / CartDrawer. */
    actions: {
      busy: pending.size > 0,
      onSetQuantity: (cart: CartDTO, item: CartItemDTO, quantity: number) =>
        void track(item.id, () =>
          setItem({ body: { sourceType: cart.sourceType, sourceId: cart.sourceId, variantId: item.variantId, quantity: Math.max(0, quantity) }, point: args }).unwrap(),
        ),
      onToggleSaved: (item: CartItemDTO, savedForLater: boolean) => void track(item.id, () => setSaved({ itemId: item.id, savedForLater, point: args }).unwrap()),
      onRemove: (item: CartItemDTO) => void track(item.id, () => remove({ itemId: item.id, point: args }).unwrap()),
      onApplyCoupon: async (cart: CartDTO, code: string | null) => {
        try {
          await applyCoupon({ cartId: cart.id, code, point: args }).unwrap();
        } catch (err) {
          throw new Error(errorMessage(err));
        }
      },
      onCheckout: (cart: CartDTO) => {
        dispatch(setCartOpen(false));
        navigate(`/checkout/${cart.id}`);
      },
    },
  };
}

const RECENT_KEY = 'recentSearches';

/** Last 8 searches, kept on this device only. */
export function useRecentSearches() {
  const [recent, setRecent] = useState<string[]>(() => storage.get<string[]>(RECENT_KEY) ?? []);
  const add = useCallback((q: string) => {
    const v = q.trim();
    if (!v) return;
    setRecent((prev) => {
      const next = [v, ...prev.filter((p) => p.toLowerCase() !== v.toLowerCase())].slice(0, 8);
      storage.set(RECENT_KEY, next);
      return next;
    });
  }, []);
  const clear = useCallback(() => {
    storage.set(RECENT_KEY, null);
    setRecent([]);
  }, []);
  return { recent, add, clear };
}

/** "Per kg / per L / per piece" reference price for a variant, or null when not meaningful. */
export function unitPriceLabel(pricePaise: number, unit: string, unitValue: number): { pricePaise: number; per: string } | null {
  switch (unit) {
    case 'GRAM':
      return unitValue > 0 && unitValue !== 1000 ? { pricePaise: Math.round((pricePaise * 1000) / unitValue), per: 'kg' } : null;
    case 'KILOGRAM':
      return unitValue > 1 ? { pricePaise: Math.round(pricePaise / unitValue), per: 'kg' } : null;
    case 'MILLILITRE':
      return unitValue > 0 && unitValue !== 1000 ? { pricePaise: Math.round((pricePaise * 1000) / unitValue), per: 'L' } : null;
    case 'LITRE':
      return unitValue > 1 ? { pricePaise: Math.round(pricePaise / unitValue), per: 'L' } : null;
    case 'PIECE':
    case 'PACK':
      return unitValue > 1 ? { pricePaise: Math.round(pricePaise / unitValue), per: 'pc' } : null;
    case 'DOZEN':
      return { pricePaise: Math.round(pricePaise / (12 * unitValue)), per: 'pc' };
    default:
      return null;
  }
}
