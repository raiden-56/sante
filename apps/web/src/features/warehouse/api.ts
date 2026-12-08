import type { OrderDetailDTO, OrderStatus, OrderSummaryDTO, Paged, PaymentDTO, PaymentStatus } from '@santhe/shared';
import { baseApi, unwrap } from '@/shared/api/baseApi';
import type {
  Batch,
  DamagedByItem,
  DispatchOrder,
  InventoryFilter,
  InventoryRow,
  LookupResult,
  Movement,
  MovementType,
  PaymentRow,
  PickOrder,
  PoStatus,
  PurchaseOrder,
  StaffMember,
  Supplier,
  Transfer,
  TransferStatus,
  WarehouseDashboard,
  WarehouseQr,
  WarehouseSummary,
} from './types';

/**
 * Warehouse endpoints. Names are prefixed with `wh` so they never collide with other features'
 * injected endpoints (all features share one RTK Query api).
 */

type W = { warehouseId: string };
type Page = { page?: number; pageSize?: number; q?: string };

/** Build a query string, skipping empty values. */
export function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

const wh = (id: string) => `/warehouses/${id}`;

export const warehouseApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    whMine: b.query<WarehouseSummary[], void>({
      query: () => '/warehouses/mine',
      transformResponse: unwrap<WarehouseSummary[]>,
      providesTags: [{ type: 'Warehouse', id: 'MINE' }],
    }),
    whDashboard: b.query<WarehouseDashboard, W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/dashboard`,
      transformResponse: unwrap<WarehouseDashboard>,
      providesTags: (_r, _e, a) => [{ type: 'Warehouse', id: `DASH-${a.warehouseId}` }, { type: 'Order', id: 'LIST' }, { type: 'Inventory', id: 'LIST' }],
    }),
    whStaff: b.query<StaffMember[], W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/staff`,
      transformResponse: unwrap<StaffMember[]>,
      providesTags: [{ type: 'Warehouse', id: 'STAFF' }],
    }),

    // Inventory
    whInventory: b.query<Paged<InventoryRow>, W & Page & { filter?: InventoryFilter; sort?: 'name' | 'stock' | 'bin' | 'updated' }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/inventory${qs(p)}`,
      providesTags: [{ type: 'Inventory', id: 'LIST' }],
    }),
    whUpsertListing: b.mutation<
      InventoryRow,
      W & { variantId: string; pricePaise: number; discountBps: number; availableQty: number; lowStockAt: number; isListed: boolean; binLocation?: string | null }
    >({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/inventory`, method: 'PUT', body }),
      transformResponse: unwrap<InventoryRow>,
      invalidatesTags: [{ type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }],
    }),
    whAdjust: b.mutation<InventoryRow, W & { variantId: string; delta: number; type: 'INWARD' | 'ADJUSTMENT' | 'DAMAGED' | 'EXPIRED' | 'RETURN'; reason: string; expectedVersion?: number }>({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/inventory/adjust`, method: 'POST', body }),
      transformResponse: unwrap<InventoryRow>,
      invalidatesTags: [{ type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }],
    }),
    whMovements: b.query<Paged<Movement>, W & Page & { variantId?: string; type?: MovementType; from?: string; to?: string }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/inventory/movements${qs(p)}`,
      providesTags: [{ type: 'Inventory', id: 'MOVES' }],
    }),
    whMarkDamaged: b.mutation<InventoryRow, W & { variantId: string; qty: number; reason: string }>({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/inventory/damaged`, method: 'POST', body }),
      transformResponse: unwrap<InventoryRow>,
      invalidatesTags: [{ type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }, { type: 'Inventory', id: 'DAMAGED' }],
    }),
    whDamaged: b.query<Paged<Movement> & { byItem: DamagedByItem[] }, W & Page>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/inventory/damaged${qs(p)}`,
      providesTags: [{ type: 'Inventory', id: 'DAMAGED' }],
    }),
    whLookup: b.query<LookupResult, W & { barcode: string }>({
      query: ({ warehouseId, barcode }) => `${wh(warehouseId)}/lookup${qs({ barcode })}`,
      transformResponse: unwrap<LookupResult>,
      keepUnusedDataFor: 30,
    }),

    whCatalogSearch: b.query<Paged<LookupResult>, W & Page>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/catalog-search${qs(p)}`,
      keepUnusedDataFor: 30,
    }),

    // Inward & batches
    whInward: b.mutation<
      { batches: Array<{ id: string; batchNumber: string; variantId: string; quantity: number }>; units: number; purchaseOrderId: string | null },
      W & {
        supplierId?: string | null;
        purchaseOrderId?: string | null;
        items: Array<{ variantId: string; quantity: number; costPaise: number; batchNumber: string; mfgDate?: string | null; expiryDate?: string | null }>;
      }
    >({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/inward`, method: 'POST', body }),
      transformResponse: unwrap,
      invalidatesTags: [{ type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }, { type: 'Inventory', id: 'BATCHES' }, { type: 'PurchaseOrder', id: 'LIST' }],
    }),
    whBatches: b.query<Paged<Batch>, W & Page & { expiringWithinDays?: number; expired?: boolean; includeEmpty?: boolean }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/batches${qs(p)}`,
      providesTags: [{ type: 'Inventory', id: 'BATCHES' }],
    }),
    whExpireBatch: b.mutation<{ batchId: string; removedQty: number; remainingBefore: number }, W & { batchId: string }>({
      query: ({ warehouseId, batchId }) => ({ url: `${wh(warehouseId)}/batches/${batchId}/expire`, method: 'POST' }),
      transformResponse: unwrap,
      invalidatesTags: [{ type: 'Inventory', id: 'BATCHES' }, { type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }],
    }),

    // Suppliers
    whSuppliers: b.query<Paged<Supplier>, Page & { includeInactive?: boolean }>({
      query: (p) => `/warehouses/suppliers${qs(p)}`,
      providesTags: [{ type: 'Supplier', id: 'LIST' }],
    }),
    whSaveSupplier: b.mutation<
      Supplier,
      { id?: string; name: string; contactName?: string | null; phone?: string | null; email?: string | null; gstin?: string | null; address?: string | null; isActive?: boolean }
    >({
      query: ({ id, ...body }) => (id ? { url: `/warehouses/suppliers/${id}`, method: 'PUT', body } : { url: '/warehouses/suppliers', method: 'POST', body }),
      transformResponse: unwrap<Supplier>,
      invalidatesTags: [{ type: 'Supplier', id: 'LIST' }],
    }),
    whDeleteSupplier: b.mutation<{ deleted: boolean }, { id: string }>({
      query: ({ id }) => ({ url: `/warehouses/suppliers/${id}`, method: 'DELETE' }),
      transformResponse: unwrap<{ deleted: boolean }>,
      invalidatesTags: [{ type: 'Supplier', id: 'LIST' }],
    }),

    // Purchase orders
    whPurchaseOrders: b.query<Paged<PurchaseOrder>, W & Page & { status?: PoStatus; open?: boolean }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/purchase-orders${qs(p)}`,
      providesTags: [{ type: 'PurchaseOrder', id: 'LIST' }],
    }),
    whPurchaseOrder: b.query<PurchaseOrder, W & { poId: string }>({
      query: ({ warehouseId, poId }) => `${wh(warehouseId)}/purchase-orders/${poId}`,
      transformResponse: unwrap<PurchaseOrder>,
      providesTags: (_r, _e, a) => [{ type: 'PurchaseOrder', id: a.poId }, { type: 'PurchaseOrder', id: 'LIST' }],
    }),
    whCreatePurchaseOrder: b.mutation<PurchaseOrder, W & { supplierId: string; expectedAt?: string | null; items: Array<{ variantId: string; qty: number; costPaise: number }> }>({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/purchase-orders`, method: 'POST', body }),
      transformResponse: unwrap<PurchaseOrder>,
      invalidatesTags: [{ type: 'PurchaseOrder', id: 'LIST' }, { type: 'Supplier', id: 'LIST' }],
    }),
    whSetPoStatus: b.mutation<PurchaseOrder, W & { poId: string; status: 'ORDERED' | 'CANCELLED' }>({
      query: ({ warehouseId, poId, status }) => ({ url: `${wh(warehouseId)}/purchase-orders/${poId}/status`, method: 'PATCH', body: { status } }),
      transformResponse: unwrap<PurchaseOrder>,
      invalidatesTags: (_r, _e, a) => [{ type: 'PurchaseOrder', id: 'LIST' }, { type: 'PurchaseOrder', id: a.poId }],
    }),

    // Transfers
    whTransfers: b.query<Paged<Transfer>, W & Page & { status?: TransferStatus; direction?: 'IN' | 'OUT' }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/transfers${qs(p)}`,
      providesTags: [{ type: 'Warehouse', id: 'TRANSFERS' }],
    }),
    whTransferDestinations: b.query<Array<{ id: string; code: string; name: string }>, W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/transfer-destinations`,
      transformResponse: unwrap<Array<{ id: string; code: string; name: string }>>,
    }),
    whCreateTransfer: b.mutation<Transfer, W & { toWarehouseId: string; items: Array<{ variantId: string; qty: number }> }>({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/transfers`, method: 'POST', body }),
      transformResponse: unwrap<Transfer>,
      invalidatesTags: [{ type: 'Warehouse', id: 'TRANSFERS' }, { type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }],
    }),
    whTransferAction: b.mutation<Transfer, { transferId: string; action: 'receive' | 'cancel' }>({
      query: ({ transferId, action }) => ({ url: `/warehouses/transfers/${transferId}/${action}`, method: 'POST' }),
      transformResponse: unwrap<Transfer>,
      invalidatesTags: [{ type: 'Warehouse', id: 'TRANSFERS' }, { type: 'Inventory', id: 'LIST' }, { type: 'Inventory', id: 'MOVES' }],
    }),

    // Orders, picking & dispatch
    whOrders: b.query<Paged<OrderSummaryDTO>, W & Page & { status?: OrderStatus; statuses?: string; scope?: 'active' | 'completed' | 'cancelled'; from?: string; to?: string }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/orders${qs(p)}`,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    whOrderCounts: b.query<Partial<Record<OrderStatus, number>>, W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/orders/counts`,
      transformResponse: unwrap<Partial<Record<OrderStatus, number>>>,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    whPickQueue: b.query<PickOrder[], W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/pick-queue`,
      transformResponse: unwrap<PickOrder[]>,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    whDispatch: b.query<DispatchOrder[], W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/dispatch`,
      transformResponse: unwrap<DispatchOrder[]>,
      providesTags: [{ type: 'Order', id: 'LIST' }, 'Assignment'],
    }),
    whPayments: b.query<Paged<PaymentRow>, W & Page & { status?: PaymentStatus }>({
      query: ({ warehouseId, ...p }) => `${wh(warehouseId)}/payments${qs(p)}`,
      providesTags: [{ type: 'Order', id: 'LIST' }, 'Payment'],
    }),
    whOrder: b.query<OrderDetailDTO, string>({
      query: (id) => `/orders/${id}`,
      transformResponse: unwrap<OrderDetailDTO>,
      providesTags: (_r, _e, id) => [{ type: 'Order', id }],
    }),
    whTransition: b.mutation<OrderDetailDTO, { orderId: string; to: OrderStatus; note?: string; prepMinutes?: number }>({
      query: ({ orderId, ...body }) => ({ url: `/orders/${orderId}/transition`, method: 'POST', body }),
      transformResponse: unwrap<OrderDetailDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.orderId }, { type: 'Order', id: 'LIST' }],
    }),
    whMarkItems: b.mutation<OrderDetailDTO, { orderId: string; items: Array<{ orderItemId: string; isUnavailable: boolean; replacementVariantId?: string | null }> }>({
      query: ({ orderId, items }) => ({ url: `/orders/${orderId}/items`, method: 'POST', body: { items } }),
      transformResponse: unwrap<OrderDetailDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.orderId }, { type: 'Order', id: 'LIST' }],
    }),
    whRequestRider: b.mutation<{ offered: boolean }, { orderId: string }>({
      query: ({ orderId }) => ({ url: `/orders/${orderId}/request-rider`, method: 'POST' }),
      transformResponse: unwrap<{ offered: boolean }>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.orderId }, { type: 'Order', id: 'LIST' }, 'Assignment'],
    }),
    whVerifyPayment: b.mutation<
      PaymentDTO,
      { orderId: string; merchantSideConfirmed: true; amountReceivedPaise: number; transactionRef?: string | null; idempotencyKey: string }
    >({
      query: ({ orderId, ...body }) => ({ url: `/orders/${orderId}/payment/verify`, method: 'POST', body }),
      transformResponse: unwrap<PaymentDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.orderId }, { type: 'Order', id: 'LIST' }, 'Payment'],
    }),

    // Merchant QR
    whQrs: b.query<WarehouseQr[], W>({
      query: ({ warehouseId }) => `${wh(warehouseId)}/qrs`,
      transformResponse: unwrap<WarehouseQr[]>,
      providesTags: [{ type: 'MerchantQr', id: 'WH' }],
    }),
    whCreateQr: b.mutation<WarehouseQr, W & { provider: string; merchantName: string; upiId?: string | null; qrImageUrl: string; ownershipDeclaration: true }>({
      query: ({ warehouseId, ...body }) => ({ url: `${wh(warehouseId)}/qrs`, method: 'POST', body }),
      transformResponse: unwrap<WarehouseQr>,
      invalidatesTags: [{ type: 'MerchantQr', id: 'WH' }],
    }),
    whUpdateQr: b.mutation<WarehouseQr, W & { qrId: string; isActive?: boolean; remove?: boolean }>({
      query: ({ warehouseId, qrId, isActive, remove }) =>
        remove ? { url: `${wh(warehouseId)}/qrs/${qrId}`, method: 'DELETE' } : { url: `${wh(warehouseId)}/qrs/${qrId}`, method: 'PATCH', body: { isActive } },
      transformResponse: unwrap<WarehouseQr>,
      invalidatesTags: [{ type: 'MerchantQr', id: 'WH' }],
    }),
  }),
});

export const {
  useWhMineQuery,
  useWhDashboardQuery,
  useWhStaffQuery,
  useWhInventoryQuery,
  useWhUpsertListingMutation,
  useWhAdjustMutation,
  useWhMovementsQuery,
  useWhMarkDamagedMutation,
  useWhDamagedQuery,
  useLazyWhLookupQuery,
  useLazyWhCatalogSearchQuery,
  useWhInwardMutation,
  useWhBatchesQuery,
  useWhExpireBatchMutation,
  useWhSuppliersQuery,
  useWhSaveSupplierMutation,
  useWhDeleteSupplierMutation,
  useWhPurchaseOrdersQuery,
  useWhPurchaseOrderQuery,
  useWhCreatePurchaseOrderMutation,
  useWhSetPoStatusMutation,
  useWhTransfersQuery,
  useWhTransferDestinationsQuery,
  useWhCreateTransferMutation,
  useWhTransferActionMutation,
  useWhOrdersQuery,
  useWhOrderCountsQuery,
  useWhPickQueueQuery,
  useWhDispatchQuery,
  useWhPaymentsQuery,
  useWhOrderQuery,
  useWhTransitionMutation,
  useWhMarkItemsMutation,
  useWhRequestRiderMutation,
  useWhVerifyPaymentMutation,
  useWhQrsQuery,
  useWhCreateQrMutation,
  useWhUpdateQrMutation,
} = warehouseApi;
