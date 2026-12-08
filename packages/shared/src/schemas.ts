import { z } from 'zod';
import {
  COUPON_TYPES,
  ORDER_STATUSES,
  PAYMENT_TYPES,
  QR_PROVIDERS,
  SHOP_CATEGORIES,
  SOURCE_TYPES,
  TICKET_CATEGORIES,
  TICKET_STATUSES,
  UNITS,
  VEHICLE_TYPES,
} from './enums.js';

/** Request bodies shared by the API (validation) and the web app (React Hook Form resolvers). */

export const indianPhone = z
  .string()
  .trim()
  .transform((v) => v.replace(/\s|-/g, ''))
  .pipe(z.string().regex(/^(\+91)?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'))
  .transform((v) => (v.startsWith('+91') ? v : `+91${v}`));

export const pincode = z.string().regex(/^5\d{5}$/, 'Enter a valid Karnataka PIN code');
export const password = z
  .string()
  .min(8, 'At least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Include a letter')
  .regex(/\d/, 'Include a number');
export const latitude = z.number().min(-90).max(90);
export const longitude = z.number().min(-180).max(180);
export const paise = z.number().int().min(0);
export const uuid = z.string().uuid();
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM');

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
});

// ── Auth ──
export const otpRequestSchema = z.object({ phone: indianPhone });
export const otpVerifySchema = z.object({
  phone: indianPhone,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  fullName: z.string().trim().min(2).max(80).optional(),
});
export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your name').max(80),
  email: z.string().trim().toLowerCase().email(),
  phone: indianPhone.optional(),
  password,
});
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1, 'Enter your password'),
});
export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email() });
export const resetPasswordSchema = z.object({ token: z.string().min(20), password });
export const changePasswordSchema = z.object({ currentPassword: z.string().optional(), newPassword: password });

// ── Profile / addresses ──
export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(80).optional(),
  email: z.string().trim().toLowerCase().email().optional(),
  locale: z.enum(['en', 'kn']).optional(),
});
export const addressSchema = z.object({
  label: z.string().trim().min(1).max(30),
  contactName: z.string().trim().min(2).max(80),
  contactPhone: indianPhone,
  line1: z.string().trim().min(3).max(200),
  line2: z.string().trim().max(200).optional().nullable(),
  landmark: z.string().trim().max(120).optional().nullable(),
  pincode,
  city: z.string().trim().min(2).max(60),
  lat: latitude,
  lng: longitude,
  isDefault: z.boolean().optional(),
});
export const notificationPrefsSchema = z.object({
  orderUpdates: z.boolean(),
  promotions: z.boolean(),
  push: z.boolean(),
  sms: z.boolean(),
  email: z.boolean(),
});

// ── Location ──
export const serviceabilityQuery = z.object({ lat: z.coerce.number(), lng: z.coerce.number() });
export const locationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  nameKn: z.string().trim().max(80).optional().nullable(),
  district: z.string().trim().min(2).default('Gadag'),
  centerLat: latitude,
  centerLng: longitude,
  isActive: z.boolean().default(true),
  pincodes: z.array(pincode).default([]),
});
export const zoneSchema = z.object({
  locationId: uuid,
  name: z.string().trim().min(2).max(80),
  centerLat: latitude,
  centerLng: longitude,
  radiusKm: z.number().min(0.5).max(40),
  isActive: z.boolean().default(true),
  baseDeliveryFeePaise: paise,
  perKmFeePaise: paise,
  freeDeliveryAbovePaise: paise,
  minOrderPaise: paise,
  handlingFeePaise: paise,
  baseEtaMinutes: z.number().int().min(5).max(180),
});

// ── Catalogue ──
export const catalogQuery = paginationQuery.extend({
  category: z.string().optional(),
  brand: z.string().optional(),
  shopId: uuid.optional(),
  source: z.enum(SOURCE_TYPES).optional(),
  minPrice: z.coerce.number().int().optional(),
  maxPrice: z.coerce.number().int().optional(),
  // z.coerce.boolean() would read "false" as true, so parse the string explicitly.
  inStock: z
    .enum(['true', 'false', '1', '0'])
    .transform((v) => v === 'true' || v === '1')
    .optional(),
  maxDistanceKm: z.coerce.number().optional(),
  sort: z.enum(['relevance', 'price_asc', 'price_desc', 'rating', 'distance', 'newest', 'discount']).default('relevance'),
  lat: z.coerce.number().optional(),
  lng: z.coerce.number().optional(),
  collection: z.enum(['bestsellers', 'trending', 'local', 'festival', 'offers', 'warehouse']).optional(),
});

export const variantInputSchema = z.object({
  id: uuid.optional(),
  sku: z.string().trim().min(2).max(60),
  barcode: z.string().trim().max(60).optional().nullable(),
  label: z.string().trim().min(1).max(40),
  unit: z.enum(UNITS),
  unitValue: z.number().positive(),
  mrpPaise: paise.min(1),
  basePricePaise: paise.min(1),
});
export const productSchema = z.object({
  name: z.string().trim().min(2).max(120),
  nameKn: z.string().trim().max(120).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  descriptionKn: z.string().trim().max(2000).optional().nullable(),
  categoryId: uuid,
  brandId: uuid.optional().nullable(),
  images: z.array(z.string()).max(8).default([]),
  tags: z.array(z.string().max(30)).max(20).default([]),
  isLocalSpecial: z.boolean().default(false),
  isFestival: z.boolean().default(false),
  variants: z.array(variantInputSchema).min(1, 'Add at least one variant'),
});
export const categorySchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(2).max(60),
  nameKn: z.string().trim().max(60).optional().nullable(),
  parentId: uuid.optional().nullable(),
  sortOrder: z.number().int().default(0),
  commissionBps: z.number().int().min(0).max(5000),
  taxBps: z.number().int().min(0).max(2800),
  isActive: z.boolean().default(true),
});
export const brandSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().trim().min(1).max(60),
  isLocal: z.boolean().default(false),
});

// ── Inventory ──
export const listingSchema = z.object({
  variantId: uuid,
  pricePaise: paise.min(1),
  discountBps: z.number().int().min(0).max(9000).default(0),
  availableQty: z.number().int().min(0),
  lowStockAt: z.number().int().min(0).default(5),
  isListed: z.boolean().default(true),
  binLocation: z.string().max(30).optional().nullable(),
});
export const stockAdjustSchema = z.object({
  variantId: uuid,
  delta: z.number().int().refine((v) => v !== 0, 'Delta cannot be zero'),
  type: z.enum(['INWARD', 'ADJUSTMENT', 'DAMAGED', 'EXPIRED', 'RETURN']),
  reason: z.string().trim().min(3).max(200),
  /** Optimistic lock: the version the client last saw. */
  expectedVersion: z.number().int().optional(),
});
export const stockInwardSchema = z.object({
  supplierId: uuid.optional().nullable(),
  purchaseOrderId: uuid.optional().nullable(),
  items: z
    .array(
      z.object({
        variantId: uuid,
        quantity: z.number().int().positive(),
        costPaise: paise,
        batchNumber: z.string().trim().min(1).max(40),
        mfgDate: z.coerce.date().optional().nullable(),
        expiryDate: z.coerce.date().optional().nullable(),
      }),
    )
    .min(1),
});
export const supplierSchema = z.object({
  name: z.string().trim().min(2).max(120),
  contactName: z.string().trim().max(80).optional().nullable(),
  phone: indianPhone.optional().nullable(),
  email: z.string().email().optional().nullable(),
  gstin: z.string().trim().max(15).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
});
export const purchaseOrderSchema = z.object({
  supplierId: uuid,
  expectedAt: z.coerce.date().optional().nullable(),
  items: z.array(z.object({ variantId: uuid, qty: z.number().int().positive(), costPaise: paise })).min(1),
});
export const stockTransferSchema = z.object({
  toWarehouseId: uuid,
  items: z.array(z.object({ variantId: uuid, qty: z.number().int().positive() })).min(1),
});

// ── Cart / checkout ──
export const cartItemSchema = z.object({
  sourceType: z.enum(SOURCE_TYPES),
  sourceId: uuid,
  variantId: uuid,
  quantity: z.number().int().min(0).max(50),
});
export const cartQuery = z.object({ addressId: uuid.optional(), lat: z.coerce.number().optional(), lng: z.coerce.number().optional() });
export const applyCouponSchema = z.object({ cartId: uuid, code: z.string().trim().toUpperCase().max(30).nullable() });
export const checkoutSchema = z.object({
  cartId: uuid,
  addressId: uuid,
  paymentType: z.enum(PAYMENT_TYPES).refine((v) => v !== 'GATEWAY', 'Online gateway is not configured yet'),
  deliveryInstructions: z.string().trim().max(300).optional().nullable(),
  couponCode: z.string().trim().toUpperCase().max(30).optional().nullable(),
  /** Client-generated UUID; retries with the same key return the original order. */
  idempotencyKey: uuid,
  /** Total the customer saw. If the server total differs, checkout is refused with the new breakdown. */
  expectedTotalPaise: paise,
});

// ── Orders ──
export const orderListQuery = paginationQuery.extend({
  status: z.enum(ORDER_STATUSES).optional(),
  scope: z.enum(['active', 'completed', 'cancelled']).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});
export const orderTransitionSchema = z.object({
  to: z.enum(ORDER_STATUSES),
  note: z.string().trim().max(300).optional(),
  prepMinutes: z.number().int().min(1).max(120).optional(),
});
export const cancelOrderSchema = z.object({ reason: z.string().trim().min(3).max(300) });
export const markItemsSchema = z.object({
  items: z.array(z.object({ orderItemId: uuid, isUnavailable: z.boolean(), replacementVariantId: uuid.optional().nullable() })),
});

// ── Payments ──
export const customerPaymentReferenceSchema = z.object({
  transactionRef: z.string().trim().min(6).max(40).optional().nullable(),
});
export const verifyPaymentSchema = z.object({
  /** Delivery partner / retailer must tick "I checked the merchant app and the money arrived". */
  merchantSideConfirmed: z.literal(true, { errorMap: () => ({ message: 'Confirm that you checked the merchant account' }) }),
  amountReceivedPaise: paise,
  transactionRef: z.string().trim().max(40).optional().nullable(),
  idempotencyKey: uuid,
});
export const reversePaymentSchema = z.object({
  reason: z.string().trim().min(10, 'Explain why this confirmation is being reversed').max(500),
  newStatus: z.enum(['AWAITING_VERIFICATION', 'DISPUTED', 'FAILED']),
  idempotencyKey: uuid,
});
export const merchantQrSchema = z.object({
  provider: z.enum(QR_PROVIDERS),
  merchantName: z.string().trim().min(2).max(100),
  upiId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$/, 'Enter a valid UPI ID')
    .optional()
    .nullable(),
  qrImageUrl: z.string().min(1, 'Upload the QR image'),
  ownershipDeclaration: z.literal(true, {
    errorMap: () => ({ message: 'Confirm that this QR belongs to your business' }),
  }),
});
export const refundRequestSchema = z.object({ amountPaise: paise.min(1), reason: z.string().trim().min(5).max(500) });
export const refundDecisionSchema = z.object({
  status: z.enum(['APPROVED', 'REJECTED', 'PROCESSED']),
  method: z.enum(['UPI', 'CASH', 'STORE_CREDIT']).optional(),
  reference: z.string().trim().max(60).optional(),
});

// ── Delivery ──
export const riderRegistrationSchema = z.object({
  vehicleType: z.enum(VEHICLE_TYPES),
  vehicleNumber: z.string().trim().toUpperCase().regex(/^KA\s?\d{1,2}\s?[A-Z]{0,3}\s?\d{1,4}$/, 'Enter a Karnataka vehicle number, e.g. KA26 AB 1234'),
  licenceNumber: z.string().trim().min(8).max(20),
  homeZoneId: uuid.optional().nullable(),
  documents: z.array(z.object({ type: z.enum(['DRIVING_LICENCE', 'AADHAAR_MASKED', 'RC', 'PHOTO']), url: z.string().min(1) })).min(2),
});
export const riderLocationSchema = z.object({ lat: latitude, lng: longitude, orderId: uuid.optional() });
export const assignmentResponseSchema = z.object({ accept: z.boolean(), reason: z.string().trim().max(200).optional() });
export const deliveryOtpSchema = z.object({ otp: z.string().regex(/^\d{4}$/, 'Enter the 4-digit OTP') });
export const reportIssueSchema = z.object({ orderId: uuid, category: z.enum(TICKET_CATEGORIES), description: z.string().trim().min(5).max(1000) });

// ── Retailer ──
export const shopRegistrationSchema = z.object({
  ownerName: z.string().trim().min(2).max(80),
  shopName: z.string().trim().min(2).max(120),
  shopNameKn: z.string().trim().max(120).optional().nullable(),
  phone: indianPhone,
  email: z.string().trim().email().optional().nullable(),
  category: z.enum(SHOP_CATEGORIES),
  addressLine: z.string().trim().min(5).max(300),
  pincode,
  lat: latitude,
  lng: longitude,
  photos: z.array(z.string()).min(1, 'Add at least one shop photo').max(6),
  businessName: z.string().trim().max(120).optional().nullable(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/, 'Invalid GSTIN')
    .optional()
    .nullable()
    .or(z.literal('')),
  licences: z
    .array(z.object({ type: z.string().min(2).max(40), number: z.string().min(2).max(60), url: z.string().optional().nullable() }))
    .default([]),
  bankAccountNo: z.string().regex(/^\d{9,18}$/, 'Enter a valid account number'),
  bankIfsc: z.string().toUpperCase().regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC'),
  bankHolder: z.string().trim().min(2).max(80),
  serviceRadiusKm: z.number().min(0.5).max(15).default(3),
  openingTime: hhmm.default('07:00'),
  closingTime: hhmm.default('22:00'),
});
export const shopSettingsSchema = z.object({
  isOpen: z.boolean().optional(),
  openingTime: hhmm.optional(),
  closingTime: hhmm.optional(),
  avgPrepMinutes: z.number().int().min(1).max(120).optional(),
  serviceRadiusKm: z.number().min(0.5).max(15).optional(),
  description: z.string().max(500).optional(),
});

// ── Admin ──
export const approvalDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
  reason: z.string().trim().max(500).optional(),
  commissionBps: z.number().int().min(0).max(5000).optional(),
}).refine((v) => v.decision === 'APPROVED' || (v.reason && v.reason.length >= 5), {
  message: 'A reason is required',
  path: ['reason'],
});
export const userStatusSchema = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED']), reason: z.string().trim().min(5).max(500) });
export const userRolesSchema = z.object({ roles: z.array(z.string()).min(1) });
export const couponSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{3,20}$/),
  description: z.string().trim().min(3).max(200),
  type: z.enum(COUPON_TYPES),
  valueBps: z.number().int().min(0).max(10000).default(0),
  flatPaise: paise.default(0),
  maxDiscountPaise: paise.optional().nullable(),
  minOrderPaise: paise.default(0),
  usageLimit: z.number().int().positive().optional().nullable(),
  perUserLimit: z.number().int().positive().default(1),
  sourceType: z.enum(SOURCE_TYPES).optional().nullable(),
  shopId: uuid.optional().nullable(),
  startsAt: z.coerce.date(),
  endsAt: z.coerce.date(),
  isActive: z.boolean().default(true),
});
export const warehouseSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{3,20}$/),
  name: z.string().trim().min(2).max(120),
  addressLine: z.string().trim().min(5).max(300),
  pincode,
  lat: latitude,
  lng: longitude,
  zoneId: uuid.optional().nullable(),
  serviceRadiusKm: z.number().min(0.5).max(30),
  openingTime: hhmm,
  closingTime: hhmm,
  maxOrdersPerHour: z.number().int().min(1).max(2000),
  avgPickMinutes: z.number().int().min(1).max(60),
  isActive: z.boolean().default(true),
});
export const warehouseStaffSchema = z.object({
  phone: indianPhone,
  fullName: z.string().trim().min(2).max(80),
  position: z.enum(['MANAGER', 'PICKER', 'PACKER', 'DISPATCHER']),
});
export const settingUpdateSchema = z.object({ value: z.unknown() });
export const allocationRulesSchema = z.object({
  strategy: z.enum(['WAREHOUSE_FIRST', 'NEAREST', 'FASTEST', 'RETAILER_FIRST']),
  maxDistanceKm: z.number().min(1).max(50),
  reservationTimeoutMinutes: z.number().int().min(5).max(240),
  autoAssignRiders: z.boolean(),
});
export const broadcastSchema = z.object({
  roles: z.array(z.string()).min(1),
  title: z.string().trim().min(3).max(80),
  body: z.string().trim().min(3).max(300),
});

// ── Support / reviews ──
export const ticketSchema = z.object({
  orderId: uuid.optional().nullable(),
  category: z.enum(TICKET_CATEGORIES),
  subject: z.string().trim().min(5).max(120),
  description: z.string().trim().min(10).max(2000),
  attachments: z.array(z.string()).max(5).default([]),
});
export const ticketReplySchema = z.object({
  body: z.string().trim().min(1).max(2000),
  attachments: z.array(z.string()).max(5).default([]),
  isInternal: z.boolean().default(false),
  status: z.enum(TICKET_STATUSES).optional(),
});
export const reviewSchema = z.object({
  orderId: uuid,
  productId: uuid.optional().nullable(),
  shopId: uuid.optional().nullable(),
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional().nullable(),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;
export type AddressInput = z.infer<typeof addressSchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type ShopRegistrationInput = z.infer<typeof shopRegistrationSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
