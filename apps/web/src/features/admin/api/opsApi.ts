import type {
  ApprovalStatus,
  FulfilmentSourceType,
  MerchantQrProvider,
  OrderStatus,
  OrderSummaryDTO,
  Paged,
  PageMeta,
  PaymentType,
  ShopCategory,
  TicketCategory,
  TicketDTO,
  TicketStatus,
  UnitOfMeasure,
  VehicleType,
} from '@santhe/shared';
import { baseApi, unwrap } from '@/shared/api/baseApi';
import { toQueryString, type ParamValue } from '../hooks/useListParams';

/**
 * Admin "operations" endpoints: approvals, shops, merchant QRs, warehouses, riders, catalogue,
 * coupons/promotions, locations/zones and support tickets. Types mirror apps/api/src/modules/admin/*.routes.ts.
 * Endpoint names are prefixed with `ops` so they never collide with other features' injected endpoints.
 */

type Args = Record<string, ParamValue> | void;
const qs = (path: string, args: Args) => `${path}${toQueryString(args ?? undefined)}`;
const COUNTS = { type: 'Admin' as const, id: 'COUNTS' };

// ── Shops & QRs ──

export interface ShopRow {
  id: string;
  code: string;
  name: string;
  nameKn: string | null;
  category: ShopCategory;
  status: ApprovalStatus;
  isOpen: boolean;
  ownerId: string;
  ownerName: string;
  ownerPhone: string | null;
  phone: string;
  pincode: string;
  zoneName: string | null;
  commissionBps: number | null;
  rating: number;
  photo: string | null;
  createdAt: string;
  approvedAt: string | null;
}

export interface MerchantQrSummary {
  id: string;
  provider: MerchantQrProvider;
  merchantName: string;
  upiId: string | null;
  qrImageUrl: string;
  ownershipStatus: ApprovalStatus;
  isActive: boolean;
  verifiedAt: string | null;
  createdAt: string;
}

export interface HistoryEntry {
  action: string;
  actorName: string | null;
  at: string;
  after: unknown;
}

export interface Licence {
  type: string;
  number: string;
  url?: string | null;
  expiresAt?: string | null;
}

export interface ShopDetail {
  id: string;
  code: string;
  name: string;
  nameKn: string | null;
  category: ShopCategory;
  description: string | null;
  phone: string;
  email: string | null;
  addressLine: string;
  pincode: string;
  lat: number;
  lng: number;
  zone: { id: string; name: string } | null;
  serviceRadiusKm: number;
  photos: string[];
  licences: Licence[] | unknown;
  status: ApprovalStatus;
  rejectionReason: string | null;
  isOpen: boolean;
  openingTime: string;
  closingTime: string;
  avgPrepMinutes: number;
  commissionBps: number | null;
  rating: number;
  ratingCount: number;
  approvedAt: string | null;
  approvedByName: string | null;
  createdAt: string;
  owner: {
    id: string;
    fullName: string;
    phone: string | null;
    email: string | null;
    status: string;
    businessName: string | null;
    gstin: string | null;
    pan: string | null;
    bank: { accountMasked: string | null; ifsc: string | null; holder: string | null };
  };
  merchantQrs: MerchantQrSummary[];
  stats: { listedItems: number; deliveredOrders: number; gmvPaise: number; commissionPaise: number };
  history: HistoryEntry[];
}

export interface MerchantQrRow {
  id: string;
  ownerType: FulfilmentSourceType;
  shopId: string | null;
  warehouseId: string | null;
  ownerName: string;
  provider: MerchantQrProvider;
  merchantName: string;
  upiId: string | null;
  qrImageUrl: string;
  ownershipStatus: ApprovalStatus;
  isActive: boolean;
  verifiedByName: string | null;
  verifiedAt: string | null;
  createdAt: string;
}

export type Decision = 'APPROVED' | 'REJECTED' | 'SUSPENDED';

// ── Warehouses ──

export interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  addressLine: string;
  pincode: string;
  lat: number;
  lng: number;
  zoneId: string | null;
  zoneName: string | null;
  serviceRadiusKm: number;
  isActive: boolean;
  openingTime: string;
  closingTime: string;
  maxOrdersPerHour: number;
  avgPickMinutes: number;
  staffCount: number;
  skuCount: number;
  activeOrders: number;
}

export interface StaffRow {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  userStatus: string;
  position: string;
  isActive: boolean;
  createdAt: string;
  createdUser?: boolean;
}

export interface WarehouseDetail extends Omit<WarehouseRow, 'zoneName' | 'staffCount' | 'skuCount' | 'activeOrders'> {
  zone: { id: string; name: string } | null;
  staff: StaffRow[];
  merchantQrs: Array<{ id: string; merchantName: string; provider: MerchantQrProvider; ownershipStatus: ApprovalStatus; isActive: boolean }>;
  createdAt: string;
  updatedAt: string;
  stats: { lowStockItems: number; deliveredOrders: number; gmvPaise: number };
}

export interface WarehouseInput {
  code: string;
  name: string;
  addressLine: string;
  pincode: string;
  lat: number;
  lng: number;
  zoneId?: string | null;
  serviceRadiusKm: number;
  openingTime: string;
  closingTime: string;
  maxOrdersPerHour: number;
  avgPickMinutes: number;
  isActive: boolean;
}

// ── Riders ──

export interface RiderRow {
  userId: string;
  fullName: string;
  phone: string | null;
  userStatus: string;
  status: ApprovalStatus;
  vehicleType: VehicleType;
  vehicleNumber: string;
  isOnline: boolean;
  lastSeenAt: string | null;
  homeZoneName: string | null;
  rating: number;
  cashInHandPaise: number;
  activeAssignments: number;
  deliveries: number;
  createdAt: string;
}

export interface RiderDocument {
  type: string;
  url: string;
  verified?: boolean;
}

export interface RiderDetail {
  userId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  userStatus: string;
  status: ApprovalStatus;
  rejectionReason: string | null;
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenceNumber: string;
  documents: RiderDocument[] | unknown;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastSeenAt: string | null;
  homeZone: { id: string; name: string } | null;
  rating: number;
  cashInHandPaise: number;
  createdAt: string;
  earnings: { totalPaise: number; deliveries: number; unpaidPaise: number };
  assignments: Array<{
    id: string;
    status: string;
    offeredAt: string;
    deliveredAt: string | null;
    rejectReason: string | null;
    order: { id: string; orderNumber: string; status: OrderStatus; totalPaise: number; paymentType: PaymentType };
  }>;
  history: HistoryEntry[];
}

// ── Catalogue ──

export interface CategoryRow {
  id: string;
  slug: string;
  name: string;
  nameKn: string | null;
  parentId: string | null;
  parentName: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  commissionBps: number;
  taxBps: number;
  productCount: number;
  childCount: number;
}

export interface CategoryInput {
  slug: string;
  name: string;
  nameKn?: string | null;
  parentId?: string | null;
  sortOrder: number;
  commissionBps: number;
  taxBps: number;
  isActive: boolean;
  imageUrl?: string | null;
}

export interface BrandRow {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  isLocal: boolean;
  productCount: number;
}

export interface BrandInput {
  slug: string;
  name: string;
  isLocal: boolean;
  logoUrl?: string | null;
}

export type ProductStatus = 'ACTIVE' | 'INACTIVE' | 'PENDING_APPROVAL';

export interface ProductRow {
  id: string;
  slug: string;
  name: string;
  nameKn: string | null;
  categoryName: string;
  brandName: string | null;
  status: ProductStatus;
  imageUrl: string | null;
  variantCount: number;
  createdByShopName: string | null;
  isLocalSpecial: boolean;
  updatedAt: string;
}

export interface VariantRow {
  id: string;
  sku: string;
  barcode: string | null;
  label: string;
  unit: UnitOfMeasure;
  unitValue: number;
  mrpPaise: number;
  basePricePaise: number;
  isActive: boolean;
}

export interface ProductDetail {
  id: string;
  slug: string;
  name: string;
  nameKn: string | null;
  description: string | null;
  descriptionKn: string | null;
  categoryId: string;
  categoryName: string;
  brandId: string | null;
  brandName: string | null;
  images: string[];
  tags: string[];
  isLocalSpecial: boolean;
  isFestival: boolean;
  status: ProductStatus;
  createdByShop: { id: string; name: string } | null;
  rating: number;
  ratingCount: number;
  createdAt: string;
  updatedAt: string;
  variants: VariantRow[];
}

export interface ProductInputBody {
  name: string;
  nameKn?: string | null;
  description?: string | null;
  descriptionKn?: string | null;
  categoryId: string;
  brandId?: string | null;
  images: string[];
  tags: string[];
  isLocalSpecial: boolean;
  isFestival: boolean;
  variants: Array<{
    id?: string;
    sku: string;
    barcode?: string | null;
    label: string;
    unit: UnitOfMeasure;
    unitValue: number;
    mrpPaise: number;
    basePricePaise: number;
  }>;
}

// ── Marketing ──

export type LiveState = 'live' | 'scheduled' | 'expired';

export interface CouponRow {
  id: string;
  code: string;
  description: string;
  type: 'FLAT' | 'PERCENT' | 'FREE_DELIVERY';
  valueBps: number;
  flatPaise: number;
  maxDiscountPaise: number | null;
  minOrderPaise: number;
  usageLimit: number | null;
  perUserLimit: number;
  usedCount: number;
  sourceType: FulfilmentSourceType | null;
  shopId: string | null;
  shopName: string | null;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  state: LiveState;
  createdAt: string;
  updatedAt: string;
}

export interface CouponInput {
  code: string;
  description: string;
  type: CouponRow['type'];
  valueBps: number;
  flatPaise: number;
  maxDiscountPaise?: number | null;
  minOrderPaise: number;
  usageLimit?: number | null;
  perUserLimit: number;
  sourceType?: FulfilmentSourceType | null;
  shopId?: string | null;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

export type Placement = 'HOME_CAROUSEL' | 'FESTIVAL' | 'LOCAL_SPECIAL';

export interface PromotionRow {
  id: string;
  title: string;
  titleKn: string | null;
  subtitle: string | null;
  imageUrl: string | null;
  linkUrl: string | null;
  placement: Placement;
  sortOrder: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
  state: LiveState;
}

export interface PromotionInput {
  title: string;
  titleKn?: string | null;
  subtitle?: string | null;
  imageUrl?: string | null;
  linkUrl?: string | null;
  placement: Placement;
  sortOrder: number;
  startsAt: string;
  endsAt: string;
  isActive: boolean;
}

// ── Locations & zones ──

export interface LocationRow {
  id: string;
  name: string;
  nameKn: string | null;
  district: string;
  state: string;
  isActive: boolean;
  centerLat: number;
  centerLng: number;
  pincodes: string[];
  zoneCount: number;
  updatedAt: string;
}

export interface LocationInput {
  name: string;
  nameKn?: string | null;
  district: string;
  centerLat: number;
  centerLng: number;
  isActive: boolean;
  pincodes: string[];
}

export interface ZoneRow {
  id: string;
  locationId: string;
  locationName: string;
  name: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  isActive: boolean;
  baseDeliveryFeePaise: number;
  perKmFeePaise: number;
  freeDeliveryAbovePaise: number;
  minOrderPaise: number;
  handlingFeePaise: number;
  baseEtaMinutes: number;
  warehouses: number;
  shops: number;
  riders: number;
  activeOrders: number;
  updatedAt: string;
}

export interface ZoneInput {
  locationId: string;
  name: string;
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  isActive: boolean;
  baseDeliveryFeePaise: number;
  perKmFeePaise: number;
  freeDeliveryAbovePaise: number;
  minOrderPaise: number;
  handlingFeePaise: number;
  baseEtaMinutes: number;
}

// ── Support ──

export interface AdminTicket extends TicketDTO {
  userId: string;
  userPhone: string | null;
  orderId: string | null;
  orderStatus: OrderStatus | null;
  assignedToId: string | null;
  assignedToName: string | null;
  resolvedAt: string | null;
}

export interface AdminTicketList {
  data: AdminTicket[];
  meta: PageMeta;
  counts: Partial<Record<TicketStatus, number>>;
}

export interface TicketInput {
  orderId?: string | null;
  category: TicketCategory;
  subject: string;
  description: string;
  attachments: string[];
}

export const opsApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    // Shops
    opsShops: b.query<Paged<ShopRow>, Args>({ query: (a) => qs('/admin/shops', a), providesTags: [{ type: 'Shop', id: 'LIST' }] }),
    opsShop: b.query<ShopDetail, string>({ query: (id) => `/admin/shops/${id}`, transformResponse: unwrap<ShopDetail>, providesTags: (_r, _e, id) => [{ type: 'Shop', id }] }),
    opsShopDecision: b.mutation<unknown, { id: string; decision: Decision; reason?: string; commissionBps?: number }>({
      query: ({ id, ...body }) => ({ url: `/admin/shops/${id}/decision`, method: 'POST', body }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Shop', id: a.id }, { type: 'Shop', id: 'LIST' }, COUNTS],
    }),
    opsShopCommission: b.mutation<unknown, { id: string; commissionBps: number | null; reason: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/shops/${id}/commission`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Shop', id: a.id }, { type: 'Shop', id: 'LIST' }],
    }),
    opsMerchantQrs: b.query<Paged<MerchantQrRow>, Args>({ query: (a) => qs('/admin/merchant-qrs', a), providesTags: [{ type: 'MerchantQr', id: 'LIST' }] }),
    opsQrDecision: b.mutation<unknown, { id: string; decision: 'APPROVED' | 'REJECTED'; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/merchant-qrs/${id}/decision`, method: 'POST', body }),
      invalidatesTags: [{ type: 'MerchantQr', id: 'LIST' }, 'Shop', COUNTS],
    }),

    // Warehouses
    opsWarehouses: b.query<Paged<WarehouseRow>, Args>({ query: (a) => qs('/admin/warehouses', a), providesTags: [{ type: 'Warehouse', id: 'LIST' }] }),
    opsWarehouse: b.query<WarehouseDetail, string>({
      query: (id) => `/admin/warehouses/${id}`,
      transformResponse: unwrap<WarehouseDetail>,
      providesTags: (_r, _e, id) => [{ type: 'Warehouse', id }],
    }),
    opsCreateWarehouse: b.mutation<WarehouseRow, WarehouseInput>({
      query: (body) => ({ url: '/admin/warehouses', method: 'POST', body }),
      transformResponse: unwrap<WarehouseRow>,
      invalidatesTags: [{ type: 'Warehouse', id: 'LIST' }],
    }),
    opsUpdateWarehouse: b.mutation<unknown, { id: string; body: Partial<WarehouseInput> }>({
      query: ({ id, body }) => ({ url: `/admin/warehouses/${id}`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Warehouse', id: a.id }, { type: 'Warehouse', id: 'LIST' }],
    }),
    opsDeleteWarehouse: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/warehouses/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Warehouse', id: 'LIST' }],
    }),
    opsAddStaff: b.mutation<StaffRow, { id: string; phone: string; fullName: string; position: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/warehouses/${id}/staff`, method: 'POST', body }),
      transformResponse: unwrap<StaffRow>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Warehouse', id: a.id }, { type: 'Warehouse', id: 'LIST' }],
    }),
    opsRemoveStaff: b.mutation<unknown, { id: string; staffId: string; reason: string }>({
      query: ({ id, staffId, reason }) => ({ url: `/admin/warehouses/${id}/staff/${staffId}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Warehouse', id: a.id }, { type: 'Warehouse', id: 'LIST' }],
    }),

    // Riders
    opsRiders: b.query<Paged<RiderRow>, Args>({ query: (a) => qs('/admin/riders', a), providesTags: [{ type: 'Rider', id: 'LIST' }] }),
    opsRider: b.query<RiderDetail, string>({ query: (id) => `/admin/riders/${id}`, transformResponse: unwrap<RiderDetail>, providesTags: (_r, _e, id) => [{ type: 'Rider', id }] }),
    opsRiderDecision: b.mutation<unknown, { userId: string; decision: Decision; reason?: string }>({
      query: ({ userId, ...body }) => ({ url: `/admin/riders/${userId}/decision`, method: 'POST', body }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Rider', id: a.userId }, { type: 'Rider', id: 'LIST' }, COUNTS],
    }),
    opsCashDeposit: b.mutation<{ userId: string; cashInHandPaise: number }, { userId: string; amountPaise: number; reference: string }>({
      query: ({ userId, ...body }) => ({ url: `/admin/riders/${userId}/cash-deposit`, method: 'POST', body }),
      transformResponse: unwrap<{ userId: string; cashInHandPaise: number }>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Rider', id: a.userId }, { type: 'Rider', id: 'LIST' }],
    }),

    // Catalogue
    opsCategories: b.query<CategoryRow[], Args>({ query: (a) => qs('/admin/categories', a), transformResponse: unwrap<CategoryRow[]>, providesTags: [{ type: 'Catalog', id: 'CATEGORIES' }] }),
    opsSaveCategory: b.mutation<unknown, { id?: string; body: Partial<CategoryInput> }>({
      query: ({ id, body }) => (id ? { url: `/admin/categories/${id}`, method: 'PATCH', body } : { url: '/admin/categories', method: 'POST', body }),
      invalidatesTags: [{ type: 'Catalog', id: 'CATEGORIES' }],
    }),
    opsDeleteCategory: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/categories/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Catalog', id: 'CATEGORIES' }],
    }),
    opsBrands: b.query<Paged<BrandRow>, Args>({ query: (a) => qs('/admin/brands', a), providesTags: [{ type: 'Catalog', id: 'BRANDS' }] }),
    opsSaveBrand: b.mutation<unknown, { id?: string; body: Partial<BrandInput> }>({
      query: ({ id, body }) => (id ? { url: `/admin/brands/${id}`, method: 'PATCH', body } : { url: '/admin/brands', method: 'POST', body }),
      invalidatesTags: [{ type: 'Catalog', id: 'BRANDS' }],
    }),
    opsDeleteBrand: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/brands/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Catalog', id: 'BRANDS' }],
    }),
    opsProducts: b.query<Paged<ProductRow>, Args>({ query: (a) => qs('/admin/products', a), providesTags: [{ type: 'Product', id: 'LIST' }] }),
    opsProduct: b.query<ProductDetail, string>({ query: (id) => `/admin/products/${id}`, transformResponse: unwrap<ProductDetail>, providesTags: (_r, _e, id) => [{ type: 'Product', id }] }),
    opsSaveProduct: b.mutation<ProductDetail, { id?: string; body: Partial<ProductInputBody> }>({
      query: ({ id, body }) => (id ? { url: `/admin/products/${id}`, method: 'PATCH', body } : { url: '/admin/products', method: 'POST', body }),
      transformResponse: unwrap<ProductDetail>,
      invalidatesTags: (r) => [{ type: 'Product', id: 'LIST' }, ...(r ? [{ type: 'Product' as const, id: r.id }] : [])],
    }),
    opsProductStatus: b.mutation<unknown, { id: string; status: ProductStatus; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/products/${id}/status`, method: 'PATCH', body }),
      invalidatesTags: (_r, _e, a) => [{ type: 'Product', id: 'LIST' }, { type: 'Product', id: a.id }],
    }),

    // Marketing
    opsCoupons: b.query<Paged<CouponRow>, Args>({ query: (a) => qs('/admin/coupons', a), providesTags: [{ type: 'Coupon', id: 'LIST' }] }),
    opsSaveCoupon: b.mutation<unknown, { id?: string; body: Partial<CouponInput> }>({
      query: ({ id, body }) => (id ? { url: `/admin/coupons/${id}`, method: 'PATCH', body } : { url: '/admin/coupons', method: 'POST', body }),
      invalidatesTags: [{ type: 'Coupon', id: 'LIST' }],
    }),
    opsDeleteCoupon: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/coupons/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Coupon', id: 'LIST' }],
    }),
    opsPromotions: b.query<Paged<PromotionRow>, Args>({ query: (a) => qs('/admin/promotions', a), providesTags: [{ type: 'Coupon', id: 'PROMOS' }] }),
    opsSavePromotion: b.mutation<unknown, { id?: string; body: Partial<PromotionInput> }>({
      query: ({ id, body }) => (id ? { url: `/admin/promotions/${id}`, method: 'PATCH', body } : { url: '/admin/promotions', method: 'POST', body }),
      invalidatesTags: [{ type: 'Coupon', id: 'PROMOS' }],
    }),
    opsDeletePromotion: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/promotions/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Coupon', id: 'PROMOS' }],
    }),

    // Locations & zones
    opsLocations: b.query<LocationRow[], Args>({ query: (a) => qs('/admin/locations', a), transformResponse: unwrap<LocationRow[]>, providesTags: [{ type: 'Location', id: 'LIST' }] }),
    opsSaveLocation: b.mutation<LocationRow, { id?: string; body: Partial<LocationInput> }>({
      query: ({ id, body }) => (id ? { url: `/admin/locations/${id}`, method: 'PATCH', body } : { url: '/admin/locations', method: 'POST', body }),
      transformResponse: unwrap<LocationRow>,
      invalidatesTags: [{ type: 'Location', id: 'LIST' }, { type: 'Zone', id: 'LIST' }],
    }),
    opsLocationActive: b.mutation<unknown, { id: string; isActive: boolean; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/locations/${id}/active`, method: 'PATCH', body }),
      invalidatesTags: [{ type: 'Location', id: 'LIST' }, { type: 'Zone', id: 'LIST' }],
    }),
    opsDeleteLocation: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/locations/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Location', id: 'LIST' }, { type: 'Zone', id: 'LIST' }],
    }),
    opsZones: b.query<ZoneRow[], Args>({ query: (a) => qs('/admin/zones', a), transformResponse: unwrap<ZoneRow[]>, providesTags: [{ type: 'Zone', id: 'LIST' }] }),
    opsSaveZone: b.mutation<unknown, { id?: string; body: Partial<ZoneInput> }>({
      query: ({ id, body }) => (id ? { url: `/admin/zones/${id}`, method: 'PATCH', body } : { url: '/admin/zones', method: 'POST', body }),
      invalidatesTags: [{ type: 'Zone', id: 'LIST' }, { type: 'Location', id: 'LIST' }],
    }),
    opsZoneActive: b.mutation<unknown, { id: string; isActive: boolean; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/admin/zones/${id}/active`, method: 'PATCH', body }),
      invalidatesTags: [{ type: 'Zone', id: 'LIST' }],
    }),
    opsDeleteZone: b.mutation<unknown, { id: string; reason: string }>({
      query: ({ id, reason }) => ({ url: `/admin/zones/${id}`, method: 'DELETE', body: { reason } }),
      invalidatesTags: [{ type: 'Zone', id: 'LIST' }, { type: 'Location', id: 'LIST' }],
    }),

    // Support desk (agents)
    opsTickets: b.query<AdminTicketList, Args>({ query: (a) => qs('/support/admin/tickets', a), providesTags: [{ type: 'Ticket', id: 'ADMIN_LIST' }] }),
    opsTicket: b.query<AdminTicket, string>({ query: (id) => `/support/admin/tickets/${id}`, transformResponse: unwrap<AdminTicket>, providesTags: (_r, _e, id) => [{ type: 'Ticket', id }] }),
    opsAgents: b.query<Array<{ id: string; fullName: string }>, void>({
      query: () => '/support/admin/agents',
      transformResponse: unwrap<Array<{ id: string; fullName: string }>>,
    }),
    opsUpdateTicket: b.mutation<AdminTicket, { id: string; status?: TicketStatus; assignedToId?: string | null }>({
      query: ({ id, ...body }) => ({ url: `/support/admin/tickets/${id}`, method: 'PATCH', body }),
      transformResponse: unwrap<AdminTicket>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Ticket', id: a.id }, { type: 'Ticket', id: 'ADMIN_LIST' }, COUNTS],
    }),
    opsReplyTicket: b.mutation<AdminTicket, { id: string; body: string; attachments: string[]; isInternal: boolean; status?: TicketStatus }>({
      query: ({ id, ...body }) => ({ url: `/support/admin/tickets/${id}/messages`, method: 'POST', body }),
      transformResponse: unwrap<AdminTicket>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Ticket', id: a.id }, { type: 'Ticket', id: 'ADMIN_LIST' }, COUNTS],
    }),

    // Customer support (own tickets)
    opsMyTickets: b.query<Paged<TicketDTO>, Args>({ query: (a) => qs('/support/tickets', a), providesTags: [{ type: 'Ticket', id: 'MINE' }] }),
    opsMyTicket: b.query<TicketDTO, string>({ query: (id) => `/support/tickets/${id}`, transformResponse: unwrap<TicketDTO>, providesTags: (_r, _e, id) => [{ type: 'Ticket', id }] }),
    opsCreateMyTicket: b.mutation<TicketDTO, TicketInput>({
      query: (body) => ({ url: '/support/tickets', method: 'POST', body }),
      transformResponse: unwrap<TicketDTO>,
      invalidatesTags: [{ type: 'Ticket', id: 'MINE' }],
    }),
    opsReplyMyTicket: b.mutation<TicketDTO, { id: string; body: string; attachments: string[] }>({
      query: ({ id, ...body }) => ({ url: `/support/tickets/${id}/messages`, method: 'POST', body }),
      transformResponse: unwrap<TicketDTO>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Ticket', id: a.id }, { type: 'Ticket', id: 'MINE' }],
    }),
    opsMyOrders: b.query<Paged<OrderSummaryDTO>, void>({ query: () => '/orders?page=1&pageSize=20', providesTags: [{ type: 'Order', id: 'LIST' }] }),
  }),
});

export const {
  useOpsShopsQuery,
  useOpsShopQuery,
  useOpsShopDecisionMutation,
  useOpsShopCommissionMutation,
  useOpsMerchantQrsQuery,
  useOpsQrDecisionMutation,
  useOpsWarehousesQuery,
  useOpsWarehouseQuery,
  useOpsCreateWarehouseMutation,
  useOpsUpdateWarehouseMutation,
  useOpsDeleteWarehouseMutation,
  useOpsAddStaffMutation,
  useOpsRemoveStaffMutation,
  useOpsRidersQuery,
  useOpsRiderQuery,
  useOpsRiderDecisionMutation,
  useOpsCashDepositMutation,
  useOpsCategoriesQuery,
  useOpsSaveCategoryMutation,
  useOpsDeleteCategoryMutation,
  useOpsBrandsQuery,
  useOpsSaveBrandMutation,
  useOpsDeleteBrandMutation,
  useOpsProductsQuery,
  useOpsProductQuery,
  useOpsSaveProductMutation,
  useOpsProductStatusMutation,
  useOpsCouponsQuery,
  useOpsSaveCouponMutation,
  useOpsDeleteCouponMutation,
  useOpsPromotionsQuery,
  useOpsSavePromotionMutation,
  useOpsDeletePromotionMutation,
  useOpsLocationsQuery,
  useOpsSaveLocationMutation,
  useOpsLocationActiveMutation,
  useOpsDeleteLocationMutation,
  useOpsZonesQuery,
  useOpsSaveZoneMutation,
  useOpsZoneActiveMutation,
  useOpsDeleteZoneMutation,
  useOpsTicketsQuery,
  useOpsTicketQuery,
  useOpsAgentsQuery,
  useOpsUpdateTicketMutation,
  useOpsReplyTicketMutation,
  useOpsMyTicketsQuery,
  useOpsMyTicketQuery,
  useOpsCreateMyTicketMutation,
  useOpsReplyMyTicketMutation,
  useOpsMyOrdersQuery,
} = opsApi;
