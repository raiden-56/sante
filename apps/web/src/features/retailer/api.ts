import type {
  BrandDTO,
  CategoryDTO,
  OrderDetailDTO,
  OrderStatus,
  OrderSummaryDTO,
  Paged,
  PaymentDTO,
  PaymentStatus,
  ProductInput,
  ShopRegistrationInput,
} from '@santhe/shared';
import { baseApi, unwrap } from '@/shared/api/baseApi';
import type {
  ApplicationDTO,
  CatalogItemDTO,
  EarningsDTO,
  ImportResultDTO,
  InventoryRowDTO,
  MerchantQrRowDTO,
  MovementDTO,
  MyShopDTO,
  OrderCountsDTO,
  OwnProductDTO,
  PaymentRowDTO,
  ReconcileResultDTO,
  SettlementDTO,
  ShopDashboardDTO,
  ShopDetailDTO,
} from './types';

/** Query-string helper that drops empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export interface PageArgs {
  shopId: string;
  page?: number;
  pageSize?: number;
  q?: string;
}

export interface ListingBody {
  variantId: string;
  pricePaise: number;
  discountBps: number;
  availableQty: number;
  lowStockAt: number;
  isListed: boolean;
}

export interface AdjustBody {
  variantId: string;
  delta: number;
  type: 'INWARD' | 'ADJUSTMENT' | 'DAMAGED' | 'EXPIRED' | 'RETURN';
  reason: string;
  expectedVersion?: number;
}

export interface ShopSettingsBody {
  isOpen?: boolean;
  openingTime?: string;
  closingTime?: string;
  avgPrepMinutes?: number;
  serviceRadiusKm?: number;
  description?: string;
}

const base = (shopId: string) => `/retailer/shops/${shopId}`;

/** Endpoint names are prefixed with `retailer` so they never collide with other features' injections. */
export const retailerApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    // Registration
    retailerApplications: b.query<ApplicationDTO[], void>({
      query: () => '/retailer/application',
      transformResponse: unwrap<ApplicationDTO[]>,
      providesTags: [{ type: 'Retailer', id: 'APPLICATION' }],
    }),
    retailerRegister: b.mutation<{ id: string; code: string; status: string }, ShopRegistrationInput>({
      query: (body) => ({ url: '/retailer/register', method: 'POST', body }),
      transformResponse: unwrap<{ id: string; code: string; status: string }>,
      invalidatesTags: [{ type: 'Retailer', id: 'APPLICATION' }],
    }),
    retailerResubmit: b.mutation<{ id: string; code: string; status: string }, { id: string; body: ShopRegistrationInput }>({
      query: ({ id, body }) => ({ url: `/retailer/application/${id}`, method: 'PUT', body }),
      transformResponse: unwrap<{ id: string; code: string; status: string }>,
      invalidatesTags: [{ type: 'Retailer', id: 'APPLICATION' }],
    }),

    // Shops
    retailerShops: b.query<MyShopDTO[], void>({
      query: () => '/retailer/shops',
      transformResponse: unwrap<MyShopDTO[]>,
      providesTags: [{ type: 'Shop', id: 'MINE' }],
    }),
    retailerShop: b.query<ShopDetailDTO, string>({
      query: (shopId) => base(shopId),
      transformResponse: unwrap<ShopDetailDTO>,
      providesTags: (_r, _e, id) => [{ type: 'Shop', id }],
    }),
    retailerUpdateShop: b.mutation<ShopDetailDTO, { shopId: string; body: ShopSettingsBody }>({
      query: ({ shopId, body }) => ({ url: base(shopId), method: 'PATCH', body }),
      transformResponse: unwrap<ShopDetailDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Shop', id: a.shopId }, { type: 'Shop', id: 'MINE' }],
    }),
    retailerDashboard: b.query<ShopDashboardDTO, string>({
      query: (shopId) => `${base(shopId)}/dashboard`,
      transformResponse: unwrap<ShopDashboardDTO>,
      providesTags: (_r, _e, id) => [{ type: 'Retailer', id: `DASH-${id}` }, { type: 'Order', id: 'LIST' }],
    }),

    // Orders
    retailerOrders: b.query<Paged<OrderSummaryDTO>, PageArgs & { statuses?: OrderStatus[]; from?: string; to?: string }>({
      query: ({ shopId, page = 1, pageSize = 20, q, statuses, from, to }) =>
        `${base(shopId)}/orders${qs({ page, pageSize, q, statuses: statuses?.join(','), from, to })}`,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    retailerOrderCounts: b.query<OrderCountsDTO, string>({
      query: (shopId) => `${base(shopId)}/orders/counts`,
      transformResponse: unwrap<OrderCountsDTO>,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    retailerOrder: b.query<OrderDetailDTO, string>({
      query: (id) => `/orders/${id}`,
      transformResponse: unwrap<OrderDetailDTO>,
      providesTags: (_r, _e, id) => [{ type: 'Order', id }],
    }),
    retailerTransition: b.mutation<OrderDetailDTO, { id: string; to: OrderStatus; note?: string; prepMinutes?: number }>({
      query: ({ id, ...body }) => ({ url: `/orders/${id}/transition`, method: 'POST', body }),
      transformResponse: unwrap<OrderDetailDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }, { type: 'Order', id: 'LIST' }],
    }),
    retailerMarkItems: b.mutation<
      OrderDetailDTO,
      { id: string; items: Array<{ orderItemId: string; isUnavailable: boolean; replacementVariantId?: string | null }> }
    >({
      query: ({ id, items }) => ({ url: `/orders/${id}/items`, method: 'POST', body: { items } }),
      transformResponse: unwrap<OrderDetailDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }],
    }),
    retailerRequestRider: b.mutation<{ offered: boolean }, string>({
      query: (id) => ({ url: `/orders/${id}/request-rider`, method: 'POST' }),
      transformResponse: unwrap<{ offered: boolean }>,
      invalidatesTags: (_r, _e, id) => [{ type: 'Order', id }],
    }),
    retailerVerifyPayment: b.mutation<
      PaymentDTO,
      { orderId: string; amountReceivedPaise: number; transactionRef?: string | null; idempotencyKey: string }
    >({
      query: ({ orderId, ...rest }) => ({
        url: `/orders/${orderId}/payment/verify`,
        method: 'POST',
        body: { merchantSideConfirmed: true, ...rest },
      }),
      transformResponse: unwrap<PaymentDTO>,
      invalidatesTags: (_r, _e, a) => [
        { type: 'Order', id: a.orderId },
        { type: 'Order', id: 'LIST' },
        { type: 'Payment', id: a.orderId },
        { type: 'Payment', id: 'LIST' },
      ],
    }),

    // Catalogue, inventory, products
    retailerCatalogSearch: b.query<Paged<CatalogItemDTO>, PageArgs>({
      query: ({ shopId, page = 1, pageSize = 20, q }) => `${base(shopId)}/catalog-search${qs({ page, pageSize, q })}`,
      providesTags: [{ type: 'Inventory', id: 'CATALOG' }],
    }),
    retailerInventory: b.query<Paged<InventoryRowDTO>, PageArgs & { filter?: 'low' | 'out' | 'unlisted' | 'listed'; sort?: 'name' | 'stock' | 'updated' }>({
      query: ({ shopId, page = 1, pageSize = 20, q, filter, sort }) => `${base(shopId)}/inventory${qs({ page, pageSize, q, filter, sort })}`,
      providesTags: [{ type: 'Inventory', id: 'LIST' }],
    }),
    retailerUpsertListing: b.mutation<InventoryRowDTO, { shopId: string; body: ListingBody }>({
      query: ({ shopId, body }) => ({ url: `${base(shopId)}/inventory`, method: 'PUT', body }),
      transformResponse: unwrap<InventoryRowDTO>,
      invalidatesTags: (_r, _e, a) => [
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'CATALOG' },
        { type: 'Inventory', id: 'MOVES' },
        { type: 'RetailerProduct', id: 'LIST' },
        { type: 'Retailer', id: `DASH-${a.shopId}` },
      ],
    }),
    retailerAdjust: b.mutation<InventoryRowDTO, { shopId: string; body: AdjustBody }>({
      query: ({ shopId, body }) => ({ url: `${base(shopId)}/inventory/adjust`, method: 'POST', body }),
      transformResponse: unwrap<InventoryRowDTO>,
      invalidatesTags: (_r, _e, a) => [
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'MOVES' },
        { type: 'Retailer', id: `DASH-${a.shopId}` },
      ],
    }),
    retailerMovements: b.query<Paged<MovementDTO>, PageArgs & { variantId?: string }>({
      query: ({ shopId, page = 1, pageSize = 20, variantId }) => `${base(shopId)}/inventory/movements${qs({ page, pageSize, variantId })}`,
      providesTags: [{ type: 'Inventory', id: 'MOVES' }],
    }),
    retailerImportCsv: b.mutation<ImportResultDTO, { shopId: string; csv: string }>({
      query: ({ shopId, csv }) => ({ url: `${base(shopId)}/inventory/import`, method: 'POST', body: { csv } }),
      transformResponse: unwrap<ImportResultDTO>,
      invalidatesTags: [
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'MOVES' },
        { type: 'Inventory', id: 'CATALOG' },
      ],
    }),
    retailerReconcile: b.mutation<ReconcileResultDTO, { shopId: string; counts: Array<{ variantId: string; countedQty: number }> }>({
      query: ({ shopId, counts }) => ({ url: `${base(shopId)}/inventory/reconcile`, method: 'POST', body: { counts } }),
      transformResponse: unwrap<ReconcileResultDTO>,
      invalidatesTags: [
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'MOVES' },
      ],
    }),
    retailerProducts: b.query<Paged<OwnProductDTO>, PageArgs>({
      query: ({ shopId, page = 1, pageSize = 20, q }) => `${base(shopId)}/products${qs({ page, pageSize, q })}`,
      providesTags: [{ type: 'RetailerProduct', id: 'LIST' }],
    }),
    retailerCreateProduct: b.mutation<OwnProductDTO, { shopId: string; body: ProductInput }>({
      query: ({ shopId, body }) => ({ url: `${base(shopId)}/products`, method: 'POST', body }),
      transformResponse: unwrap<OwnProductDTO>,
      invalidatesTags: [
        { type: 'RetailerProduct', id: 'LIST' },
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'CATALOG' },
      ],
    }),
    retailerUpdateProduct: b.mutation<OwnProductDTO, { shopId: string; productId: string; body: ProductInput }>({
      query: ({ shopId, productId, body }) => ({ url: `${base(shopId)}/products/${productId}`, method: 'PUT', body }),
      transformResponse: unwrap<OwnProductDTO>,
      invalidatesTags: [
        { type: 'RetailerProduct', id: 'LIST' },
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'CATALOG' },
      ],
    }),
    retailerDeleteProduct: b.mutation<{ deleted: boolean }, { shopId: string; productId: string }>({
      query: ({ shopId, productId }) => ({ url: `${base(shopId)}/products/${productId}`, method: 'DELETE' }),
      transformResponse: unwrap<{ deleted: boolean }>,
      invalidatesTags: [
        { type: 'RetailerProduct', id: 'LIST' },
        { type: 'Inventory', id: 'LIST' },
        { type: 'Inventory', id: 'CATALOG' },
      ],
    }),
    /** Catalogue metadata owned by the catalog module; failures are shown as an error state in the form. */
    retailerCategories: b.query<CategoryDTO[], void>({
      query: () => '/catalog/categories',
      transformResponse: unwrap<CategoryDTO[]>,
      providesTags: [{ type: 'Catalog', id: 'CATEGORIES' }],
    }),
    retailerBrands: b.query<BrandDTO[], void>({
      query: () => '/catalog/brands',
      transformResponse: unwrap<BrandDTO[]>,
      providesTags: [{ type: 'Catalog', id: 'BRANDS' }],
    }),

    // Merchant QR & payments
    retailerQrs: b.query<MerchantQrRowDTO[], string>({
      query: (shopId) => `${base(shopId)}/qrs`,
      transformResponse: unwrap<MerchantQrRowDTO[]>,
      providesTags: [{ type: 'MerchantQr', id: 'LIST' }],
    }),
    retailerCreateQr: b.mutation<
      MerchantQrRowDTO,
      { shopId: string; body: { provider: string; merchantName: string; upiId?: string | null; qrImageUrl: string; ownershipDeclaration: true } }
    >({
      query: ({ shopId, body }) => ({ url: `${base(shopId)}/qrs`, method: 'POST', body }),
      transformResponse: unwrap<MerchantQrRowDTO>,
      invalidatesTags: [{ type: 'MerchantQr', id: 'LIST' }],
    }),
    retailerToggleQr: b.mutation<MerchantQrRowDTO, { shopId: string; qrId: string; isActive: boolean }>({
      query: ({ shopId, qrId, isActive }) => ({ url: `${base(shopId)}/qrs/${qrId}`, method: 'PATCH', body: { isActive } }),
      transformResponse: unwrap<MerchantQrRowDTO>,
      invalidatesTags: [{ type: 'MerchantQr', id: 'LIST' }],
    }),
    retailerDeleteQr: b.mutation<MerchantQrRowDTO, { shopId: string; qrId: string }>({
      query: ({ shopId, qrId }) => ({ url: `${base(shopId)}/qrs/${qrId}`, method: 'DELETE' }),
      transformResponse: unwrap<MerchantQrRowDTO>,
      invalidatesTags: [{ type: 'MerchantQr', id: 'LIST' }],
    }),
    retailerPayments: b.query<Paged<PaymentRowDTO>, PageArgs & { status?: PaymentStatus }>({
      query: ({ shopId, page = 1, pageSize = 20, status }) => `${base(shopId)}/payments${qs({ page, pageSize, status })}`,
      providesTags: [
        { type: 'Payment', id: 'LIST' },
        { type: 'Order', id: 'LIST' },
      ],
    }),

    // Earnings
    retailerSettlements: b.query<Paged<SettlementDTO>, PageArgs>({
      query: ({ shopId, page = 1, pageSize = 20 }) => `${base(shopId)}/settlements${qs({ page, pageSize })}`,
      providesTags: [{ type: 'Settlement', id: 'LIST' }],
    }),
    retailerEarnings: b.query<EarningsDTO, { shopId: string; from?: string; to?: string }>({
      query: ({ shopId, from, to }) => `${base(shopId)}/earnings${qs({ from, to })}`,
      transformResponse: unwrap<EarningsDTO>,
      providesTags: [{ type: 'Settlement', id: 'EARNINGS' }],
    }),
  }),
});

export const {
  useRetailerApplicationsQuery,
  useRetailerRegisterMutation,
  useRetailerResubmitMutation,
  useRetailerShopsQuery,
  useRetailerShopQuery,
  useRetailerUpdateShopMutation,
  useRetailerDashboardQuery,
  useRetailerOrdersQuery,
  useRetailerOrderCountsQuery,
  useRetailerOrderQuery,
  useRetailerTransitionMutation,
  useRetailerMarkItemsMutation,
  useRetailerRequestRiderMutation,
  useRetailerVerifyPaymentMutation,
  useRetailerCatalogSearchQuery,
  useRetailerInventoryQuery,
  useRetailerUpsertListingMutation,
  useRetailerAdjustMutation,
  useRetailerMovementsQuery,
  useRetailerImportCsvMutation,
  useRetailerReconcileMutation,
  useRetailerProductsQuery,
  useRetailerCreateProductMutation,
  useRetailerUpdateProductMutation,
  useRetailerDeleteProductMutation,
  useRetailerCategoriesQuery,
  useRetailerBrandsQuery,
  useRetailerQrsQuery,
  useRetailerCreateQrMutation,
  useRetailerToggleQrMutation,
  useRetailerDeleteQrMutation,
  useRetailerPaymentsQuery,
  useRetailerSettlementsQuery,
  useRetailerEarningsQuery,
} = retailerApi;
