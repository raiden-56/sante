import type { MerchantQrDTO, OrderStatus, PaymentStatus, PaymentType, SeriesPoint } from '@santhe/shared';

/** Response shapes of /api/v1/warehouses/** (mirrors apps/api/src/modules/warehouses). */

export interface WarehouseSummary {
  id: string;
  code: string;
  name: string;
  addressLine: string;
  zoneName: string | null;
  isActive: boolean;
  openingTime: string;
  closingTime: string;
  maxOrdersPerHour: number;
  avgPickMinutes: number;
  position: string | null;
}

export interface WarehouseDashboard {
  warehouse: { name: string; code: string; maxOrdersPerHour: number };
  ordersToday: number;
  ordersByStatusToday: Partial<Record<OrderStatus, number>>;
  ordersLastHour: number;
  capacityPerHour: number;
  capacityUsedPct: number;
  lowStockCount: number;
  outOfStockCount: number;
  expiringIn7Days: { batches: number; units: number };
  expiredNotWrittenOff: number;
  damagedQty: number;
  pendingPurchaseOrders: number;
  draftPurchaseOrders: number;
  incomingTransfers: number;
  ordersSeries: SeriesPoint[];
  deliveredSeries: SeriesPoint[];
}

export interface InventoryRow {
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
  binLocation?: string | null;
  damagedQty?: number;
  updatedAt: string;
}

export type InventoryFilter = 'low' | 'out' | 'unlisted' | 'listed';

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

export interface Movement {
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

export interface DamagedByItem {
  variantId: string;
  damagedQty: number;
  binLocation: string | null;
  sku: string;
  productName: string;
  variantLabel: string;
}

export interface LookupResult {
  variant: {
    id: string;
    sku: string;
    barcode: string | null;
    label: string;
    mrpPaise: number;
    basePricePaise: number;
    productId: string;
    productName: string;
    productNameKn: string | null;
    imageUrl: string | null;
  };
  inventory: InventoryRow | null;
}

export interface Batch {
  id: string;
  batchNumber: string;
  variantId: string;
  sku: string;
  productName: string;
  variantLabel: string;
  supplierName: string | null;
  quantity: number;
  remainingQty: number;
  costPaise: number;
  mfgDate: string | null;
  expiryDate: string | null;
  receivedAt: string;
  daysToExpiry: number | null;
  isExpired: boolean;
}

export interface Supplier {
  id: string;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  address: string | null;
  isActive: boolean;
  purchaseOrders: number;
  createdAt: string;
}

export type PoStatus = 'DRAFT' | 'ORDERED' | 'PARTIALLY_RECEIVED' | 'RECEIVED' | 'CANCELLED';

export interface PoItem {
  variantId: string;
  qty: number;
  costPaise: number;
  receivedQty: number;
  sku: string;
  barcode: string | null;
  productName: string;
  variantLabel: string;
}

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  status: PoStatus;
  supplier: { id: string; name: string };
  totalPaise: number;
  expectedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  orderedQty: number;
  receivedQty: number;
  items: PoItem[];
}

export type TransferStatus = 'REQUESTED' | 'IN_TRANSIT' | 'RECEIVED' | 'CANCELLED';

export interface Transfer {
  id: string;
  status: TransferStatus;
  direction: 'IN' | 'OUT' | null;
  from: { id: string; code: string; name: string };
  to: { id: string; code: string; name: string };
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  items: Array<{ variantId: string; qty: number; sku: string; productName: string; variantLabel: string }>;
}

export interface PickLine {
  id: string;
  variantId: string;
  productName: string;
  variantLabel: string;
  quantity: number;
  sku: string;
  barcode: string | null;
  imageUrl: string | null;
  binLocation: string | null;
  isUnavailable: boolean;
}

export interface PickOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  placedAt: string;
  acceptedAt: string | null;
  etaMinutes: number;
  customerName: string;
  totalPaise: number;
  itemCount: number;
  unitCount: number;
  items: PickLine[];
}

export interface DispatchOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  totalPaise: number;
  itemCount: number;
  customerName: string;
  placedAt: string;
  packedAt: string | null;
  waitingMinutes: number | null;
  distanceKm: number;
  assignment: {
    id: string;
    status: string;
    offeredAt: string;
    riderName: string;
    riderPhone: string | null;
    vehicleNumber: string;
    vehicleType: string;
  } | null;
}

export interface PaymentRow {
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

export interface StaffMember {
  id: string;
  userId: string;
  fullName: string;
  phone: string | null;
  email: string | null;
  position: string;
  isActive: boolean;
  lastLoginAt: string | null;
  since: string;
}

export interface WarehouseQr extends MerchantQrDTO {
  createdAt: string;
  updatedAt: string;
  verifiedAt: string | null;
  inUseAtCheckout?: boolean;
}
