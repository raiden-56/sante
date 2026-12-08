import type {
  KpiDTO,
  OrderDetailDTO,
  OrderSummaryDTO,
  PageMeta,
  Paged,
  PaymentDTO,
  PaymentStatus,
  PaymentType,
  SeriesPoint,
} from '@santhe/shared';
import { baseApi, unwrap } from '@/shared/api/baseApi';
import { toQueryString, type ParamValue } from '../hooks/useListParams';

/** Response shapes mirror apps/api/src/modules/admin/*.routes.ts (see docs/api/admin.md). */

export type Args = Record<string, ParamValue>;

export interface RangeDTO {
  from: string;
  to: string;
}

export interface RetailerPerf {
  shopId: string;
  name: string;
  orders: number;
  delivered: number;
  cancelled: number;
  gmvPaise: number;
  commissionPaise: number;
  avgPrepMinutes: number | null;
  rating: number;
}
export interface WarehousePerf {
  warehouseId: string;
  name: string;
  code: string;
  orders: number;
  delivered: number;
  cancelled: number;
  gmvPaise: number;
  avgPickMinutes: number | null;
  avgDeliveryMinutes: number | null;
}
export interface RiderPerf {
  partnerId: string;
  name: string;
  deliveries: number;
  avgDeliveryMinutes: number | null;
  rejectedOffers: number;
  earningsPaise: number;
  rating: number;
}

export interface DashboardDTO {
  range: RangeDTO;
  kpis: KpiDTO;
  charts: {
    dailyRevenue: SeriesPoint[];
    weeklyOrders: SeriesPoint[];
    monthlyRevenue: SeriesPoint[];
    categorySales: SeriesPoint[];
    retailerPerformance: RetailerPerf[];
    warehousePerformance: WarehousePerf[];
    deliveryPerformance: RiderPerf[];
  };
}

export interface AnalyticsDTO {
  range: RangeDTO;
  demandByZone: Array<{ zoneId: string; zoneName: string; locationId: string; locationName: string; orders: number; delivered: number; gmvPaise: number; customers: number }>;
  demandByLocation: Array<{ locationId: string; name: string; orders: number; delivered: number; gmvPaise: number }>;
  gmvVsNet: Array<{ label: string; gmvPaise: number; netRevenuePaise: number }>;
  retailers: RetailerPerf[];
  warehouses: WarehousePerf[];
  riders: RiderPerf[];
  retention: {
    customers: number;
    repeatCustomers: number;
    repeatOrderRate: number;
    returningCustomers: number;
    newCustomers: number;
    ordersPerCustomer: number;
  };
  topProducts: Array<{ variantId: string; productName: string; variantLabel: string; quantity: number; revenuePaise: number; orders: number }>;
  reconciliation: {
    byStatus: Array<{ status: PaymentStatus; count: number; amountPaise: number; receivedPaise: number }>;
    byType: Array<{ type: PaymentType; count: number; amountPaise: number; receivedPaise: number }>;
    codCashInHandPaise: number;
    deliveredNotVerified: number;
  };
}

export type AdminOrderRow = OrderSummaryDTO & { zoneName: string; riderName: string | null; cancelReason: string | null };

export interface PaymentRow {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  customerName: string;
  sourceType: 'SHOP' | 'WAREHOUSE';
  sourceName: string;
  type: PaymentType;
  status: PaymentStatus;
  amountPaise: number;
  receivedPaise: number;
  differencePaise: number;
  customerReference: string | null;
  merchantName: string | null;
  provider: string | null;
  lastVerification: { action: string; actorName: string; actorRole: string; amountPaise: number; transactionRef: string | null; reason: string | null; at: string } | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentSummaryDTO {
  range: RangeDTO;
  totals: { count: number; amountPaise: number; receivedPaise: number; outstandingPaise: number };
  byStatus: Array<{ status: PaymentStatus; count: number; amountPaise: number; receivedPaise: number }>;
  byType: Array<{ type: PaymentType; count: number; amountPaise: number; receivedPaise: number }>;
  bySource: Array<{ sourceType: string; sourceId: string; sourceName: string; count: number; amountPaise: number; receivedPaise: number }>;
  codCashInHand: Array<{ partnerId: string; name: string; phone: string | null; cashInHandPaise: number; isOnline: boolean }>;
  codCashInHandTotalPaise: number;
}

export type RefundStatus = 'REQUESTED' | 'APPROVED' | 'REJECTED' | 'PROCESSED';
export interface RefundRow {
  id: string;
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  orderTotalPaise: number;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  customerName: string;
  customerPhone: string | null;
  amountPaise: number;
  reason: string;
  status: RefundStatus;
  method: string | null;
  reference: string | null;
  requestedByName: string | null;
  processedByName: string | null;
  processedAt: string | null;
  createdAt: string;
  receivedPaise: number;
  refundablePaise: number;
}

export type SettlementStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'ON_HOLD';
export interface SettlementRow {
  id: string;
  shopId: string;
  shopName: string;
  shopCode: string;
  periodStart: string;
  periodEnd: string;
  grossPaise: number;
  commissionPaise: number;
  adjustmentsPaise: number;
  netPaise: number;
  status: SettlementStatus;
  reference: string | null;
  paidAt: string | null;
  orderCount: number;
  createdAt: string;
}
export interface SettlementList {
  data: SettlementRow[];
  meta: PageMeta;
  summary: Array<{ status: SettlementStatus; count: number; netPaise: number }>;
}
export interface SettlementDetail {
  id: string;
  shopId: string;
  periodStart: string;
  periodEnd: string;
  grossPaise: number;
  commissionPaise: number;
  adjustmentsPaise: number;
  netPaise: number;
  status: SettlementStatus;
  reference: string | null;
  paidAt: string | null;
  shop: { id: string; name: string; code: string; bank: { ifsc: string | null; holder: string | null; accountMasked: string | null } };
  commissions: Array<{ id: string; orderId: string; orderNumber: string; deliveredAt: string | null; basePaise: number; rateBps: number; amountPaise: number; orderTotalPaise: number }>;
}

export interface UserRow {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'PENDING_VERIFICATION';
  locale: 'en' | 'kn';
  roles: string[];
  lastLoginAt: string | null;
  createdAt: string;
  isSystem: boolean;
}
export interface UserDetail extends UserRow {
  phoneVerified: boolean;
  emailVerified: boolean;
  roleDetails: Array<{ code: string; name: string; grantedAt: string; grantedBy: string | null }>;
  shops: Array<{ id: string; name: string; code: string; status: string }>;
  warehouses: Array<{ warehouseId: string; name: string; code: string; position: string; isActive: boolean }>;
  rider: { status: string; vehicleNumber: string; isOnline: boolean; cashInHandPaise: number } | null;
  stats: { orders: number; activeSessions: number; tickets: number };
  recentOrders: Array<{ id: string; orderNumber: string; status: string; totalPaise: number; placedAt: string }>;
}

export interface RoleRow {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  immutable: boolean;
  userCount: number;
  permissions: string[];
}
export interface PermissionRow {
  id: string;
  code: string;
  description: string | null;
}

export interface SettingRow {
  key: string;
  value: Record<string, unknown>;
  defaultValue: Record<string, unknown>;
  isDefault: boolean;
  description: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
}

export interface AuditRow {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string | null;
}

export interface BroadcastRow {
  broadcastId: string;
  title: string;
  body: string;
  roles: string[];
  sentAt: string;
  sentByName: string | null;
  recipients: number;
  read: number;
}

export interface RiderOption {
  userId: string;
  fullName: string;
  phone: string | null;
  isOnline: boolean;
  activeAssignments: number;
  vehicleNumber: string;
}

/** Endpoint names are prefixed with `core` so they never collide with the ops part of the admin console. */
export const coreApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    coreDashboard: b.query<DashboardDTO, { from?: string; to?: string }>({
      query: (a) => `/admin/dashboard${toQueryString(a)}`,
      transformResponse: unwrap<DashboardDTO>,
      providesTags: [{ type: 'Admin', id: 'DASHBOARD' }],
    }),
    coreAnalytics: b.query<AnalyticsDTO, { from?: string; to?: string }>({
      query: (a) => `/admin/analytics${toQueryString(a)}`,
      transformResponse: unwrap<AnalyticsDTO>,
      providesTags: [{ type: 'Admin', id: 'ANALYTICS' }],
    }),

    coreOrders: b.query<Paged<AdminOrderRow>, Args>({
      query: (a) => `/admin/orders${toQueryString(a)}`,
      providesTags: [{ type: 'Order', id: 'LIST' }],
    }),
    coreOrderDetail: b.query<OrderDetailDTO, string>({
      query: (id) => `/orders/${id}`,
      transformResponse: unwrap<OrderDetailDTO>,
      providesTags: (_r, _e, id) => [{ type: 'Order', id }],
    }),
    coreCancelOrder: b.mutation<OrderDetailDTO, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/orders/${id}/cancel`, method: 'POST', body: { reason } }),
      transformResponse: unwrap<OrderDetailDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }, { type: 'Order', id: 'LIST' }, 'Refund', 'Payment'],
    }),
    coreReassignOrder: b.mutation<{ offered: boolean }, { id: string; partnerId?: string; reason: string }>({
      query: ({ id, ...body }) => ({ url: `/orders/${id}/reassign`, method: 'POST', body }),
      transformResponse: unwrap<{ offered: boolean }>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }, { type: 'Order', id: 'LIST' }],
    }),
    coreReversePayment: b.mutation<PaymentDTO, { id: string; reason: string; newStatus: 'AWAITING_VERIFICATION' | 'DISPUTED' | 'FAILED'; idempotencyKey: string }>({
      query: ({ id, ...body }) => ({ url: `/orders/${id}/payment/reverse`, method: 'POST', body }),
      transformResponse: unwrap<PaymentDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }, { type: 'Order', id: 'LIST' }, 'Payment'],
    }),
    coreDisputePayment: b.mutation<PaymentDTO, { id: string; reason: string; idempotencyKey: string }>({
      query: ({ id, ...body }) => ({ url: `/orders/${id}/payment/dispute`, method: 'POST', body }),
      transformResponse: unwrap<PaymentDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Order', id: a.id }, { type: 'Order', id: 'LIST' }, 'Payment'],
    }),
    coreReassignCandidates: b.query<RiderOption[], void>({
      query: () => '/admin/riders?status=APPROVED&online=true&pageSize=50',
      transformResponse: (r: Paged<RiderOption>) => r.data,
      providesTags: ['Rider'],
    }),

    corePayments: b.query<Paged<PaymentRow>, Args>({
      query: (a) => `/admin/payments${toQueryString(a)}`,
      providesTags: [{ type: 'Payment', id: 'LIST' }],
    }),
    corePaymentSummary: b.query<PaymentSummaryDTO, { from?: string; to?: string }>({
      query: (a) => `/admin/payments/summary${toQueryString(a)}`,
      transformResponse: unwrap<PaymentSummaryDTO>,
      providesTags: [{ type: 'Payment', id: 'SUMMARY' }],
    }),

    coreRefunds: b.query<Paged<RefundRow>, Args>({
      query: (a) => `/admin/refunds${toQueryString(a)}`,
      providesTags: ['Refund'],
    }),
    coreCreateRefund: b.mutation<unknown, { orderId: string; amountPaise: number; reason: string }>({
      query: (body) => ({ url: '/admin/refunds', method: 'POST', body }),
      invalidatesTags: ['Refund', { type: 'Admin', id: 'COUNTS' }],
    }),
    coreDecideRefund: b.mutation<unknown, { id: string; status: 'APPROVED' | 'REJECTED' | 'PROCESSED'; method?: 'UPI' | 'CASH' | 'STORE_CREDIT'; reference?: string; note?: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/refunds/${id}/decision`, method: 'POST', body }),
      invalidatesTags: ['Refund', 'Payment', { type: 'Order', id: 'LIST' }, { type: 'Admin', id: 'COUNTS' }],
    }),

    coreSettlements: b.query<SettlementList, Args>({
      query: (a) => `/admin/settlements${toQueryString(a)}`,
      providesTags: [{ type: 'Settlement', id: 'LIST' }],
    }),
    coreSettlement: b.query<SettlementDetail, string>({
      query: (id) => `/admin/settlements/${id}`,
      transformResponse: unwrap<SettlementDetail>,
      providesTags: (_r, _e, id) => [{ type: 'Settlement', id }],
    }),
    coreGenerateSettlements: b.mutation<{ created: number; periodStart: string; periodEnd: string }, { periodStart: string; periodEnd: string }>({
      query: (body) => ({ url: '/admin/settlements/generate', method: 'POST', body }),
      transformResponse: unwrap<{ created: number; periodStart: string; periodEnd: string }>,
      invalidatesTags: ['Settlement'],
    }),
    corePaySettlement: b.mutation<unknown, { id: string; reference: string; note?: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/settlements/${id}/pay`, method: 'POST', body }),
      invalidatesTags: ['Settlement'],
    }),
    coreSettlementStatus: b.mutation<unknown, { id: string; status: 'PENDING' | 'PROCESSING' | 'ON_HOLD'; reason: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/settlements/${id}/status`, method: 'PATCH', body }),
      invalidatesTags: ['Settlement'],
    }),

    coreUsers: b.query<Paged<UserRow>, Args>({
      query: (a) => `/admin/users${toQueryString(a)}`,
      providesTags: [{ type: 'User', id: 'LIST' }],
    }),
    coreUser: b.query<UserDetail, string>({
      query: (id) => `/admin/users/${id}`,
      transformResponse: unwrap<UserDetail>,
      providesTags: (_r, _e, id) => [{ type: 'User', id }],
    }),
    coreSetUserStatus: b.mutation<UserRow, { id: string; status: 'ACTIVE' | 'SUSPENDED'; reason: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/users/${id}/status`, method: 'PATCH', body }),
      transformResponse: unwrap<UserRow>,
      invalidatesTags: (_r, _e, a) => [{ type: 'User', id: a.id }, { type: 'User', id: 'LIST' }],
    }),
    coreSetUserRoles: b.mutation<UserRow, { id: string; roles: string[] }>({
      query: ({ id, roles }) => ({ url: `/admin/users/${id}/roles`, method: 'PUT', body: { roles } }),
      transformResponse: unwrap<UserRow>,
      invalidatesTags: (_r, _e, a) => [{ type: 'User', id: a.id }, { type: 'User', id: 'LIST' }, { type: 'Admin', id: 'ROLES' }],
    }),

    coreRoles: b.query<RoleRow[], void>({
      query: () => '/admin/roles',
      transformResponse: unwrap<RoleRow[]>,
      providesTags: [{ type: 'Admin', id: 'ROLES' }],
    }),
    corePermissions: b.query<PermissionRow[], void>({
      query: () => '/admin/permissions',
      transformResponse: unwrap<PermissionRow[]>,
    }),
    coreSetRolePermissions: b.mutation<{ id: string; code: string; permissions: string[] }, { id: string; permissions: string[] }>({
      query: ({ id, permissions }) => ({ url: `/admin/roles/${id}/permissions`, method: 'PUT', body: { permissions } }),
      transformResponse: unwrap<{ id: string; code: string; permissions: string[] }>,
      invalidatesTags: [{ type: 'Admin', id: 'ROLES' }],
    }),

    coreSettings: b.query<SettingRow[], void>({
      query: () => '/admin/settings',
      transformResponse: unwrap<SettingRow[]>,
      providesTags: ['Setting'],
    }),
    coreUpdateSetting: b.mutation<{ key: string; value: unknown; updatedAt: string; updatedByName: string }, { key: string; value: unknown }>({
      query: ({ key, value }) => ({ url: `/admin/settings/${encodeURIComponent(key)}`, method: 'PUT', body: { value } }),
      transformResponse: unwrap<{ key: string; value: unknown; updatedAt: string; updatedByName: string }>,
      invalidatesTags: ['Setting'],
    }),

    coreAuditLogs: b.query<Paged<AuditRow>, Args>({
      query: (a) => `/admin/audit-logs${toQueryString(a)}`,
      providesTags: ['Audit'],
    }),
    coreAuditFacets: b.query<{ actions: string[]; entityTypes: string[] }, void>({
      query: () => '/admin/audit-logs/facets',
      transformResponse: unwrap<{ actions: string[]; entityTypes: string[] }>,
      providesTags: ['Audit'],
    }),

    coreBroadcast: b.mutation<{ broadcastId: string; recipients: number; roles: string[]; title: string }, { roles: string[]; title: string; body: string }>({
      query: (body) => ({ url: '/admin/notifications/broadcast', method: 'POST', body }),
      transformResponse: unwrap<{ broadcastId: string; recipients: number; roles: string[]; title: string }>,
      invalidatesTags: [{ type: 'Notification', id: 'BROADCASTS' }, 'Audit'],
    }),
    coreBroadcasts: b.query<Paged<BroadcastRow>, Args>({
      query: (a) => `/admin/notifications/history${toQueryString(a)}`,
      providesTags: [{ type: 'Notification', id: 'BROADCASTS' }],
    }),
  }),
});

export const {
  useCoreDashboardQuery,
  useCoreAnalyticsQuery,
  useCoreOrdersQuery,
  useCoreOrderDetailQuery,
  useCoreCancelOrderMutation,
  useCoreReassignOrderMutation,
  useCoreReversePaymentMutation,
  useCoreDisputePaymentMutation,
  useCoreReassignCandidatesQuery,
  useCorePaymentsQuery,
  useCorePaymentSummaryQuery,
  useCoreRefundsQuery,
  useCoreCreateRefundMutation,
  useCoreDecideRefundMutation,
  useCoreSettlementsQuery,
  useCoreSettlementQuery,
  useCoreGenerateSettlementsMutation,
  useCorePaySettlementMutation,
  useCoreSettlementStatusMutation,
  useCoreUsersQuery,
  useCoreUserQuery,
  useCoreSetUserStatusMutation,
  useCoreSetUserRolesMutation,
  useCoreRolesQuery,
  useCorePermissionsQuery,
  useCoreSetRolePermissionsMutation,
  useCoreSettingsQuery,
  useCoreUpdateSettingMutation,
  useCoreAuditLogsQuery,
  useCoreAuditFacetsQuery,
  useCoreBroadcastMutation,
  useCoreBroadcastsQuery,
} = coreApi;
