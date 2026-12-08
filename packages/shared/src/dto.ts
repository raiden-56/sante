import type {
  ApprovalStatus,
  AssignmentStatus,
  FulfilmentSourceType,
  MerchantQrProvider,
  OrderStatus,
  PaymentStatus,
  PaymentType,
  RoleCode,
  ShopCategory,
  TicketCategory,
  TicketStatus,
} from './enums.js';
import type { PricingResult } from './pricing.js';

/**
 * Response shapes returned by the API. Every endpoint responds with
 *   { data: T }                         on success
 *   { data: T[], meta: PageMeta }       for lists
 *   { error: { code, message, details? } } on failure
 */

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}
export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}
export interface Paged<T> {
  data: T[];
  meta: PageMeta;
}

export interface AuthUserDTO {
  id: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  locale: 'en' | 'kn';
  roles: RoleCode[];
  permissions: string[];
  hasPassword: boolean;
  passkeyCount: number;
  shopIds: string[];
  warehouseIds: string[];
  riderStatus: ApprovalStatus | null;
}
export interface AuthResponseDTO {
  accessToken: string;
  expiresIn: number;
  user: AuthUserDTO;
}

export interface SessionDTO {
  id: string;
  deviceName: string | null;
  userAgent: string | null;
  ipAddress: string | null;
  lastUsedAt: string;
  createdAt: string;
  current: boolean;
}
export interface PasskeyDTO {
  id: string;
  nickname: string | null;
  deviceType: string | null;
  backedUp: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface ZoneSummaryDTO {
  id: string;
  name: string;
  locationName: string;
  minOrderPaise: number;
  freeDeliveryAbovePaise: number;
  baseEtaMinutes: number;
}
export interface ServiceabilityDTO {
  serviceable: boolean;
  zone: ZoneSummaryDTO | null;
  message: string;
  nearestWarehouse: { id: string; name: string; distanceKm: number } | null;
}

export interface AddressDTO {
  id: string;
  label: string;
  contactName: string;
  contactPhone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  pincode: string;
  city: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

export interface CategoryDTO {
  id: string;
  slug: string;
  name: string;
  nameKn: string | null;
  imageUrl: string | null;
  parentId: string | null;
  productCount?: number;
}
export interface BrandDTO {
  id: string;
  slug: string;
  name: string;
  isLocal: boolean;
}

/** One sellable offer: a variant stocked at one fulfilment location. */
export interface OfferDTO {
  sourceType: FulfilmentSourceType;
  sourceId: string;
  sourceName: string;
  variantId: string;
  variantLabel: string;
  mrpPaise: number;
  pricePaise: number;
  discountPct: number;
  availableQty: number;
  inStock: boolean;
  distanceKm: number | null;
  etaMinutes: number | null;
}

export interface ProductCardDTO {
  id: string;
  slug: string;
  name: string;
  nameKn: string | null;
  imageUrl: string | null;
  categorySlug: string;
  brandName: string | null;
  rating: number;
  ratingCount: number;
  isLocalSpecial: boolean;
  /** Best offer for the customer's location (lowest ETA, then price). */
  offer: OfferDTO | null;
}

export interface ProductVariantDTO {
  id: string;
  sku: string;
  label: string;
  unit: string;
  unitValue: number;
  mrpPaise: number;
  basePricePaise: number;
}
export interface ProductDetailDTO extends ProductCardDTO {
  description: string | null;
  descriptionKn: string | null;
  images: string[];
  category: CategoryDTO;
  brand: BrandDTO | null;
  variants: ProductVariantDTO[];
  offers: OfferDTO[];
  reviews: ReviewDTO[];
  related: ProductCardDTO[];
  isSaved: boolean;
}

export interface ReviewDTO {
  id: string;
  userName: string;
  rating: number;
  comment: string | null;
  createdAt: string;
}

export interface ShopCardDTO {
  id: string;
  code: string;
  name: string;
  nameKn: string | null;
  category: ShopCategory;
  photo: string | null;
  rating: number;
  ratingCount: number;
  isOpen: boolean;
  distanceKm: number | null;
  etaMinutes: number | null;
  addressLine: string;
}

export interface CartItemDTO {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  productNameKn: string | null;
  imageUrl: string | null;
  variantLabel: string;
  quantity: number;
  unitMrpPaise: number;
  unitPricePaise: number;
  availableQty: number;
  savedForLater: boolean;
  problem: 'OUT_OF_STOCK' | 'INSUFFICIENT_STOCK' | 'UNLISTED' | null;
}
export interface CartDTO {
  id: string;
  sourceType: FulfilmentSourceType;
  sourceId: string;
  sourceName: string;
  items: CartItemDTO[];
  couponCode: string | null;
  pricing: PricingResult | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  serviceable: boolean;
  blockingReason: string | null;
}

export interface MerchantQrDTO {
  id: string;
  provider: MerchantQrProvider;
  merchantName: string;
  upiId: string | null;
  qrImageUrl: string;
  ownershipStatus: ApprovalStatus;
  isActive: boolean;
}

export interface PaymentDTO {
  id: string;
  type: PaymentType;
  status: PaymentStatus;
  amountPaise: number;
  receivedPaise: number;
  customerReference: string | null;
  merchant: MerchantQrDTO | null;
  /** upi://pay deep link, built only when the merchant has a verified UPI ID. */
  upiIntentUrl: string | null;
  verifications: Array<{
    id: string;
    action: 'CONFIRM' | 'REVERSE' | 'DISPUTE';
    actorName: string;
    actorRole: string;
    amountPaise: number;
    transactionRef: string | null;
    reason: string | null;
    createdAt: string;
  }>;
}

export interface OrderItemDTO {
  id: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  unitMrpPaise: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  isUnavailable: boolean;
  imageUrl: string | null;
  binLocation?: string | null;
  barcode?: string | null;
}

export interface OrderSummaryDTO {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  sourceType: FulfilmentSourceType;
  sourceName: string;
  totalPaise: number;
  itemCount: number;
  placedAt: string;
  etaMinutes: number;
  customerName?: string;
}

export interface OrderDetailDTO extends OrderSummaryDTO {
  items: OrderItemDTO[];
  address: AddressDTO;
  contactPhone: string;
  deliveryInstructions: string | null;
  itemsTotalPaise: number;
  discountPaise: number;
  couponCode: string | null;
  couponDiscountPaise: number;
  deliveryFeePaise: number;
  handlingFeePaise: number;
  taxPaise: number;
  commissionPaise?: number;
  distanceKm: number;
  prepMinutes: number | null;
  cancelReason: string | null;
  timeline: Array<{ status: OrderStatus; at: string; note: string | null; actorRole: string | null }>;
  payment: PaymentDTO | null;
  rider: { id: string; name: string; phone: string | null; vehicleNumber: string; lat: number | null; lng: number | null } | null;
  source: { name: string; addressLine: string; lat: number; lng: number; phone: string | null };
  /** Only returned to the customer who owns the order, while out for delivery. */
  deliveryOtp?: string | null;
  allowedTransitions: OrderStatus[];
}

export interface AssignmentDTO {
  id: string;
  status: AssignmentStatus;
  offeredAt: string;
  order: OrderDetailDTO;
  earningPaise: number;
}

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

export interface TicketDTO {
  id: string;
  ticketNumber: string;
  category: TicketCategory;
  subject: string;
  description: string;
  status: TicketStatus;
  orderNumber: string | null;
  userName: string;
  attachments: string[];
  createdAt: string;
  updatedAt: string;
  messages: Array<{ id: string; authorName: string; authorRole: string; body: string; attachments: string[]; isInternal: boolean; createdAt: string }>;
}

export interface KpiDTO {
  gmvPaise: number;
  revenuePaise: number;
  commissionPaise: number;
  orders: number;
  activeCustomers: number;
  retailers: number;
  warehouses: number;
  deliveryPartners: number;
  pendingApprovals: number;
  pendingPayments: number;
  cancelledOrders: number;
  refundsPaise: number;
  deliverySuccessRate: number;
}

export interface SeriesPoint {
  label: string;
  value: number;
}

/** Socket.IO event names. Rooms: `user:{id}`, `order:{id}`, `shop:{id}`, `warehouse:{id}`, `riders:zone:{id}`, `admin`. */
export const SOCKET_EVENTS = {
  ORDER_UPDATED: 'order:updated',
  ORDER_NEW: 'order:new',
  RIDER_LOCATION: 'rider:location',
  ASSIGNMENT_OFFERED: 'assignment:offered',
  PAYMENT_UPDATED: 'payment:updated',
  NOTIFICATION: 'notification:new',
  INVENTORY_LOW: 'inventory:low',
} as const;
