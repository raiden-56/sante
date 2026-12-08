import type {
  ApprovalStatus,
  MerchantQrProvider,
  OrderStatus,
  PaymentStatus,
  PaymentType,
  SeriesPoint,
  ShopCategory,
  ShopRegistrationInput,
} from '@santhe/shared';

/** Response shapes of the /retailer API (apps/api/src/modules/retailers). */

export interface ApplicationDTO {
  id: string;
  code: string;
  name: string;
  nameKn: string | null;
  category: ShopCategory;
  status: ApprovalStatus;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  zoneName: string | null;
  form: ShopRegistrationInput;
}

export interface MyShopDTO {
  id: string;
  code: string;
  name: string;
  nameKn: string | null;
  category: ShopCategory;
  status: ApprovalStatus;
  isOpen: boolean;
  addressLine: string;
  photo: string | null;
}

export interface ShopDetailDTO {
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
  bank: { holder: string | null; ifsc: string | null; accountMasked: string; gstin: string | null; businessName: string | null };
}

export interface ShopDashboardDTO {
  today: { salesPaise: number; orders: number; cancelled: number };
  pendingOrders: number;
  completedOrders: number;
  totalRevenuePaise: number;
  platformCommissionPaise: number;
  estimatedSettlementPaise: number;
  unsettledOrders: number;
  awaitingPaymentVerification: number;
  lowStockCount: number;
  outOfStockCount: number;
  bestSellers: Array<{ variantId: string; productName: string; variantLabel: string; quantity: number; revenuePaise: number }>;
  lowStock: Array<{ variantId: string; productName: string; variantLabel: string; sku: string; availableQty: number; lowStockAt: number }>;
  salesSeries: SeriesPoint[];
  ordersSeries: SeriesPoint[];
}

export interface InventoryRowDTO {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  productNameKn: string | null;
  variantLabel: string;
  sku: string;
  barcode: string | null;
  imageUrl: string | null;
  mrpPaise: number;
  pricePaise: number;
  discountBps: number;
  availableQty: number;
  reservedQty: number;
  lowStockAt: number;
  isListed: boolean;
  version: number;
  isLow: boolean;
  ownProduct: boolean;
  updatedAt: string;
}

export type MovementType =
  | 'INWARD'
  | 'OUTWARD'
  | 'RESERVE'
  | 'RELEASE'
  | 'COMMIT'
  | 'ADJUSTMENT'
  | 'DAMAGED'
  | 'EXPIRED'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'RETURN';

export interface MovementDTO {
  id: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  sku: string;
  type: MovementType;
  quantity: number;
  balanceAfter: number;
  orderId: string | null;
  batchId: string | null;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface CatalogItemDTO {
  variantId: string;
  productId: string;
  productName: string;
  productNameKn: string | null;
  variantLabel: string;
  sku: string;
  barcode: string | null;
  imageUrl: string | null;
  categoryName: string;
  brandName: string | null;
  mrpPaise: number;
  basePricePaise: number;
  ownProduct: boolean;
  listing: { id: string; pricePaise: number; availableQty: number; isListed: boolean } | null;
}

export interface OwnProductDTO {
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
  status: string;
  createdAt: string;
  updatedAt: string;
  variants: Array<{
    id: string;
    sku: string;
    barcode: string | null;
    label: string;
    unit: string;
    unitValue: number;
    mrpPaise: number;
    basePricePaise: number;
    listing: { pricePaise: number; availableQty: number; isListed: boolean } | null;
  }>;
}

export interface ImportResultDTO {
  total: number;
  updated: number;
  unchanged: number;
  errors: number;
  results: Array<{ row: number; sku: string; status: 'updated' | 'error'; message: string }>;
}

export interface ReconcileResultDTO {
  lines: Array<{ variantId: string; before: number; counted: number; delta: number }>;
  adjusted: number;
}

export interface MerchantQrRowDTO {
  id: string;
  provider: MerchantQrProvider;
  merchantName: string;
  upiId: string | null;
  qrImageUrl: string;
  ownershipStatus: ApprovalStatus;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  verifiedAt: string | null;
  inUseAtCheckout?: boolean;
}

export interface PaymentRowDTO {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentType: PaymentType;
  totalPaise: number;
  amountPaise: number;
  receivedPaise: number;
  customerReference: string | null;
  customerName: string;
  placedAt: string;
  updatedAt: string | null;
}

export interface SettlementDTO {
  id: string;
  periodStart: string;
  periodEnd: string;
  grossPaise: number;
  commissionPaise: number;
  adjustmentsPaise: number;
  netPaise: number;
  status: 'PENDING' | 'PROCESSING' | 'PAID' | 'ON_HOLD';
  reference: string | null;
  paidAt: string | null;
  orderCount: number;
  createdAt: string;
}

export interface EarningsDTO {
  from: string;
  to: string;
  orders: number;
  grossPaise: number;
  commissionPaise: number;
  refundsPaise: number;
  netPaise: number;
  unsettledPaise: number;
  unsettledOrders: number;
  paidOutPaise: number;
  series: SeriesPoint[];
}

export type OrderCountsDTO = Partial<Record<OrderStatus, number>>;
