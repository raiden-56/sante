// Mirrors the Prisma enums so the web app can use them without importing Prisma.

export const ROLES = [
  'CUSTOMER',
  'RETAILER',
  'DELIVERY_PARTNER',
  'WAREHOUSE_MANAGER',
  'WAREHOUSE_STAFF',
  'SUPPORT_AGENT',
  'SUPER_ADMIN',
] as const;
export type RoleCode = (typeof ROLES)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'PACKED',
  'RIDER_ASSIGNED',
  'PICKED_UP',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'REJECTED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  'PENDING',
  'AWAITING_VERIFICATION',
  'VERIFIED',
  'FAILED',
  'PARTIALLY_PAID',
  'REFUNDED',
  'DISPUTED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_TYPES = ['UPI_QR', 'COD', 'GATEWAY'] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const SOURCE_TYPES = ['WAREHOUSE', 'SHOP'] as const;
export type FulfilmentSourceType = (typeof SOURCE_TYPES)[number];

export const APPROVAL_STATUSES = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const SHOP_CATEGORIES = [
  'GROCERY',
  'SUPERMARKET',
  'FRUITS_VEGETABLES',
  'DAIRY',
  'MEDICAL',
  'BAKERY',
  'ELECTRONICS',
  'STATIONERY',
  'GENERAL',
] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export const UNITS = ['PIECE', 'GRAM', 'KILOGRAM', 'MILLILITRE', 'LITRE', 'PACK', 'DOZEN'] as const;
export type UnitOfMeasure = (typeof UNITS)[number];

export const ASSIGNMENT_STATUSES = [
  'OFFERED',
  'ACCEPTED',
  'REJECTED',
  'PICKED_UP',
  'DELIVERED',
  'CANCELLED',
  'REASSIGNED',
] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export const QR_PROVIDERS = ['PHONEPE', 'GOOGLE_PAY', 'PAYTM', 'BANK_MERCHANT', 'OTHER_UPI'] as const;
export type MerchantQrProvider = (typeof QR_PROVIDERS)[number];

export const VEHICLE_TYPES = ['BICYCLE', 'SCOOTER', 'MOTORCYCLE', 'EV_SCOOTER'] as const;
export type VehicleType = (typeof VEHICLE_TYPES)[number];

export const TICKET_CATEGORIES = [
  'MISSING_PRODUCT',
  'DAMAGED_PRODUCT',
  'INCORRECT_PRODUCT',
  'PAYMENT_ISSUE',
  'DELIVERY_DELAY',
  'REFUND_ISSUE',
  'ACCOUNT_ISSUE',
  'OTHER',
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_STATUSES = ['OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'RESOLVED', 'CLOSED'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const COUPON_TYPES = ['FLAT', 'PERCENT', 'FREE_DELIVERY'] as const;
export type CouponType = (typeof COUPON_TYPES)[number];

export const REFUND_STATUSES = ['REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
