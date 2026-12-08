import {
  createApi,
  fetchBaseQuery,
  type BaseQueryFn,
  type FetchArgs,
  type FetchBaseQueryError,
} from '@reduxjs/toolkit/query/react';
import type { AuthResponseDTO } from '@santhe/shared';

export const API_BASE = '/api/v1';

/** Read the CSRF cookie set by the API (double-submit protection for refresh/logout). */
export function csrfToken(): string {
  const m = document.cookie.match(/(?:^|;\s*)santhe_csrf=([^;]+)/);
  return m ? decodeURIComponent(m[1]!) : '';
}

const rawBaseQuery = fetchBaseQuery({
  baseUrl: API_BASE,
  credentials: 'include',
  prepareHeaders: (headers, { getState }) => {
    const token = (getState() as { auth: { accessToken: string | null } }).auth.accessToken;
    if (token) headers.set('Authorization', `Bearer ${token}`);
    const csrf = csrfToken();
    if (csrf) headers.set('X-CSRF-Token', csrf);
    return headers;
  },
});

let refreshing: Promise<boolean> | null = null;

/**
 * On 401, perform one silent refresh (shared by concurrent requests) and retry.
 * Actions are dispatched by type string to avoid a circular import with the store.
 */
const baseQueryWithReauth: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (args, api, extra) => {
  let result = await rawBaseQuery(args, api, extra);
  const url = typeof args === 'string' ? args : args.url;
  if (result.error?.status === 401 && !url.startsWith('/auth/')) {
    refreshing ??= (async () => {
      const r = await rawBaseQuery({ url: '/auth/refresh', method: 'POST' }, api, extra);
      if (r.data) {
        api.dispatch({ type: 'auth/setCredentials', payload: (r.data as { data: AuthResponseDTO }).data });
        return true;
      }
      api.dispatch({ type: 'auth/loggedOut' });
      return false;
    })().finally(() => {
      setTimeout(() => (refreshing = null), 0);
    });
    if (await refreshing) result = await rawBaseQuery(args, api, extra);
  }
  return result;
};

/**
 * Single RTK Query API. Feature folders extend it with `baseApi.injectEndpoints({...})`
 * so each feature owns its endpoints while sharing one cache.
 */
export const baseApi = createApi({
  reducerPath: 'api',
  baseQuery: baseQueryWithReauth,
  tagTypes: [
    'Me',
    'Address',
    'Session',
    'Passkey',
    'Catalog',
    'Product',
    'Shop',
    'Cart',
    'Order',
    'Payment',
    'Notification',
    'Ticket',
    'Retailer',
    'RetailerProduct',
    'Inventory',
    'Warehouse',
    'Supplier',
    'PurchaseOrder',
    'Assignment',
    'Rider',
    'Admin',
    'User',
    'Zone',
    'Location',
    'Coupon',
    'Setting',
    'Refund',
    'Settlement',
    'MerchantQr',
    'Review',
    'Audit',
  ],
  endpoints: () => ({}),
});

/** Unwraps `{ data }` envelopes in transformResponse. */
export const unwrap = <T,>(r: { data: T }) => r.data;

/** Human-readable message from an RTK Query error. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!err || typeof err !== 'object') return fallback;
  const e = err as { status?: unknown; data?: { error?: { message?: string } } };
  if (e.data?.error?.message) return e.data.error.message;
  if (e.status === 'FETCH_ERROR') return 'You appear to be offline. Check your connection.';
  return fallback;
}

export function errorCode(err: unknown): string | null {
  const e = err as { data?: { error?: { code?: string } } } | undefined;
  return e?.data?.error?.code ?? null;
}

export function errorDetails<T = unknown>(err: unknown): T | null {
  const e = err as { data?: { error?: { details?: T } } } | undefined;
  return e?.data?.error?.details ?? null;
}

/** Field errors from a VALIDATION_ERROR response (zod flatten format). */
export function fieldErrors(err: unknown): Record<string, string[]> {
  return errorDetails<{ fieldErrors?: Record<string, string[]> }>(err)?.fieldErrors ?? {};
}
