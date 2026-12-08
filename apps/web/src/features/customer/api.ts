import type {
  BrandDTO,
  CartDTO,
  CheckoutInput,
  FulfilmentSourceType,
  OrderDetailDTO,
  OrderSummaryDTO,
  Paged,
  PaymentDTO,
  ReviewDTO,
  ShopCardDTO,
  ShopCategory,
} from '@santhe/shared';
import { baseApi, unwrap } from '@/shared/api/baseApi';
import type {
  CartPointArgs,
  CatalogCard,
  CategoryNode,
  HomeFeed,
  ProductDetail,
  ProductListArgs,
  ReviewTargets,
  ShopDetail,
  Suggestions,
} from './types';

/** `?a=1&b=2` from an object, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    sp.set(k, typeof v === 'number' && !Number.isInteger(v) ? v.toFixed(5) : String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

type Point = { lat?: number; lng?: number };

/**
 * Customer storefront endpoints (catalogue, cart, checkout, orders, payment, reviews).
 * Names are prefixed so they never collide with other features' injected endpoints.
 */
export const customerApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    // ── Catalogue ──
    catalogHome: b.query<HomeFeed, Point>({
      query: (p) => `/catalog/home${qs(p)}`,
      transformResponse: unwrap<HomeFeed>,
      providesTags: ['Catalog'],
    }),
    catalogCategories: b.query<CategoryNode[], void>({
      query: () => '/catalog/categories',
      transformResponse: unwrap<CategoryNode[]>,
      providesTags: ['Catalog'],
      keepUnusedDataFor: 600,
    }),
    catalogBrands: b.query<BrandDTO[], void>({
      query: () => '/catalog/brands',
      transformResponse: unwrap<BrandDTO[]>,
      keepUnusedDataFor: 600,
    }),
    catalogProducts: b.query<Paged<CatalogCard>, ProductListArgs>({
      query: (a) => `/catalog/products${qs({ ...a })}`,
      providesTags: ['Catalog'],
    }),
    catalogProduct: b.query<ProductDetail, { slug: string } & Point>({
      query: ({ slug, ...p }) => `/catalog/products/${encodeURIComponent(slug)}${qs(p)}`,
      transformResponse: unwrap<ProductDetail>,
      providesTags: (_r, _e, a) => [{ type: 'Product', id: a.slug }],
    }),
    catalogSuggest: b.query<Suggestions, string>({
      query: (q) => `/catalog/search/suggest${qs({ q })}`,
      transformResponse: unwrap<Suggestions>,
      keepUnusedDataFor: 60,
    }),
    catalogShops: b.query<Paged<ShopCardDTO>, { page: number; pageSize: number; q?: string; category?: ShopCategory } & Point>({
      query: (a) => `/catalog/shops${qs(a)}`,
      providesTags: ['Shop'],
    }),
    catalogShop: b.query<ShopDetail, { id: string; page: number; pageSize: number } & Point>({
      query: ({ id, ...a }) => `/catalog/shops/${id}${qs(a)}`,
      transformResponse: unwrap<ShopDetail>,
      providesTags: (_r, _e, a) => [{ type: 'Shop', id: a.id }],
    }),
    savedProducts: b.query<CatalogCard[], Point>({
      query: (p) => `/catalog/me/saved-products${qs(p)}`,
      transformResponse: unwrap<CatalogCard[]>,
      providesTags: [{ type: 'Product', id: 'SAVED' }],
    }),
    setSavedProduct: b.mutation<{ productId: string; saved: boolean }, { productId: string; slug?: string; saved: boolean }>({
      query: ({ productId, saved }) => ({ url: `/catalog/me/saved-products/${productId}`, method: saved ? 'PUT' : 'DELETE' }),
      transformResponse: unwrap<{ productId: string; saved: boolean }>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Product', id: 'SAVED' }, ...(a.slug ? [{ type: 'Product' as const, id: a.slug }] : [])],
    }),
    favouriteShops: b.query<ShopCardDTO[], Point>({
      query: (p) => `/catalog/me/favourite-shops${qs(p)}`,
      transformResponse: unwrap<ShopCardDTO[]>,
      providesTags: [{ type: 'Shop', id: 'FAVOURITES' }],
    }),
    setFavouriteShop: b.mutation<{ shopId: string; favourite: boolean }, { shopId: string; favourite: boolean }>({
      query: ({ shopId, favourite }) => ({ url: `/catalog/me/favourite-shops/${shopId}`, method: favourite ? 'PUT' : 'DELETE' }),
      transformResponse: unwrap<{ shopId: string; favourite: boolean }>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Shop', id: 'FAVOURITES' }, { type: 'Shop', id: a.shopId }],
    }),

    // ── Cart (core API, modules/cart) ──
    customerCarts: b.query<CartDTO[], CartPointArgs>({
      query: (p) => `/cart${qs(p)}`,
      transformResponse: unwrap<CartDTO[]>,
      providesTags: ['Cart'],
    }),
    setCartItem: b.mutation<
      CartDTO[],
      { body: { sourceType: FulfilmentSourceType; sourceId: string; variantId: string; quantity: number }; point: CartPointArgs }
    >({
      query: ({ body, point }) => ({ url: `/cart/items${qs(point)}`, method: 'PUT', body }),
      transformResponse: unwrap<CartDTO[]>,
      async onQueryStarted({ point }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(customerApi.util.upsertQueryData('customerCarts', point, data));
        } catch {
          /* error surfaced by the caller */
        }
      },
      invalidatesTags: (_r, err) => (err ? ['Cart'] : []),
    }),
    setCartItemSaved: b.mutation<CartDTO[], { itemId: string; savedForLater: boolean; point: CartPointArgs }>({
      query: ({ itemId, savedForLater, point }) => ({ url: `/cart/items/${itemId}${qs(point)}`, method: 'PATCH', body: { savedForLater } }),
      transformResponse: unwrap<CartDTO[]>,
      async onQueryStarted({ point }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(customerApi.util.upsertQueryData('customerCarts', point, data));
        } catch {
          /* handled by caller */
        }
      },
    }),
    removeCartItem: b.mutation<CartDTO[], { itemId: string; point: CartPointArgs }>({
      query: ({ itemId, point }) => ({ url: `/cart/items/${itemId}${qs(point)}`, method: 'DELETE' }),
      transformResponse: unwrap<CartDTO[]>,
      async onQueryStarted({ point }, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(customerApi.util.upsertQueryData('customerCarts', point, data));
        } catch {
          /* handled by caller */
        }
      },
    }),
    applyCartCoupon: b.mutation<CartDTO, { cartId: string; code: string | null; point: CartPointArgs }>({
      query: ({ cartId, code, point }) => ({ url: `/cart/coupon${qs(point)}`, method: 'POST', body: { cartId, code } }),
      transformResponse: unwrap<CartDTO>,
      invalidatesTags: ['Cart'],
    }),

    // ── Checkout & orders (core API, modules/orders) ──
    checkout: b.mutation<OrderDetailDTO, CheckoutInput>({
      query: (body) => ({ url: '/orders/checkout', method: 'POST', body }),
      transformResponse: unwrap<OrderDetailDTO>,
      invalidatesTags: ['Cart', { type: 'Order', id: 'LIST' }, 'Catalog'],
    }),
    customerOrders: b.query<Paged<OrderSummaryDTO>, { scope: 'active' | 'completed' | 'cancelled'; page: number }>({
      query: ({ scope, page }) => `/orders${qs({ scope, page, pageSize: 10 })}`,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    customerOrder: b.query<OrderDetailDTO, string>({
      query: (id) => `/orders/${id}`,
      transformResponse: unwrap<OrderDetailDTO>,
      providesTags: (_r, _e, id) => [{ type: 'Order', id }],
    }),
    customerCancelOrder: b.mutation<OrderDetailDTO, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/orders/${id}/cancel`, method: 'POST', body: { reason } }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }, { type: 'Order', id: 'LIST' }, { type: 'Payment', id: a.id }],
    }),
    customerReorder: b.mutation<{ skipped: string[] }, string>({
      query: (id) => ({ url: `/orders/${id}/reorder`, method: 'POST' }),
      transformResponse: unwrap<{ skipped: string[] }>,
      invalidatesTags: ['Cart'],
    }),

    // ── Payment (core API, modules/payments) ──
    customerPayment: b.query<PaymentDTO | null, string>({
      query: (orderId) => `/orders/${orderId}/payment`,
      transformResponse: unwrap<PaymentDTO | null>,
      providesTags: (_r, _e, id) => [{ type: 'Payment', id }],
    }),
    reportPayment: b.mutation<PaymentDTO, { orderId: string; transactionRef: string | null }>({
      query: ({ orderId, transactionRef }) => ({ url: `/orders/${orderId}/payment/reference`, method: 'POST', body: { transactionRef } }),
      transformResponse: unwrap<PaymentDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Payment', id: a.orderId }, { type: 'Order', id: a.orderId }],
    }),
    disputePayment: b.mutation<PaymentDTO, { orderId: string; reason: string; idempotencyKey: string }>({
      query: ({ orderId, ...body }) => ({ url: `/orders/${orderId}/payment/dispute`, method: 'POST', body }),
      transformResponse: unwrap<PaymentDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Payment', id: a.orderId }, { type: 'Order', id: a.orderId }],
    }),

    // ── Reviews ──
    reviewTargets: b.query<ReviewTargets, string>({
      query: (orderId) => `/reviews/orders/${orderId}`,
      transformResponse: unwrap<ReviewTargets>,
      providesTags: (_r, _e, id) => [{ type: 'Review', id }],
    }),
    createReview: b.mutation<ReviewDTO, { orderId: string; productId?: string | null; shopId?: string | null; rating: number; comment?: string | null }>({
      query: (body) => ({ url: '/reviews', method: 'POST', body }),
      transformResponse: unwrap<ReviewDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Review', id: a.orderId }, 'Product', 'Shop'],
    }),
    productReviews: b.query<Paged<ReviewDTO>, { productId?: string; shopId?: string; page: number }>({
      query: (a) => `/reviews${qs({ ...a, pageSize: 10 })}`,
      providesTags: ['Review'],
    }),
  }),
});

export const {
  useCatalogHomeQuery,
  useCatalogCategoriesQuery,
  useCatalogBrandsQuery,
  useCatalogProductsQuery,
  useCatalogProductQuery,
  useCatalogSuggestQuery,
  useCatalogShopsQuery,
  useCatalogShopQuery,
  useSavedProductsQuery,
  useSetSavedProductMutation,
  useFavouriteShopsQuery,
  useSetFavouriteShopMutation,
  useCustomerCartsQuery,
  useSetCartItemMutation,
  useSetCartItemSavedMutation,
  useRemoveCartItemMutation,
  useApplyCartCouponMutation,
  useCheckoutMutation,
  useCustomerOrdersQuery,
  useCustomerOrderQuery,
  useCustomerCancelOrderMutation,
  useCustomerReorderMutation,
  useCustomerPaymentQuery,
  useReportPaymentMutation,
  useDisputePaymentMutation,
  useReviewTargetsQuery,
  useCreateReviewMutation,
  useProductReviewsQuery,
} = customerApi;
