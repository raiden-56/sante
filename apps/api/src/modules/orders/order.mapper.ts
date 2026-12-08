import type { Prisma } from '@prisma/client';
import {
  ORDER_TRANSITIONS,
  type AddressDTO,
  type OrderDetailDTO,
  type OrderStatus,
  type OrderSummaryDTO,
  type PaymentDTO,
  type RoleCode,
} from '@santhe/shared';
import type { AuthContext } from '../../middleware/auth.js';
import { prisma } from '../../lib/prisma.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { deliveryOtpFor } from '../../lib/otp.js';
import { iso } from '../../lib/http.js';

export const orderDetailInclude = {
  customer: { select: { id: true, fullName: true, phone: true } },
  shop: { select: { id: true, name: true, addressLine: true, lat: true, lng: true, phone: true, ownerId: true } },
  warehouse: { select: { id: true, name: true, addressLine: true, lat: true, lng: true } },
  items: { include: { variant: { select: { barcode: true, product: { select: { images: true } } } } } },
  statusHistory: { orderBy: { createdAt: 'asc' as const } },
  payments: {
    orderBy: { createdAt: 'desc' as const },
    include: {
      paymentMethod: true,
      verifications: { orderBy: { createdAt: 'asc' as const }, include: { actor: { select: { fullName: true } } } },
    },
  },
  assignments: {
    orderBy: { createdAt: 'desc' as const },
    include: { partner: { include: { user: { select: { fullName: true, phone: true } } } } },
  },
} satisfies Prisma.OrderInclude;

export type OrderWithDetail = Prisma.OrderGetPayload<{ include: typeof orderDetailInclude }>;

/** Statuses changed only through dedicated endpoints (rider flow, OTP handover). */
const DEDICATED: OrderStatus[] = ['RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED'];

export const ACTIVE_ASSIGNMENT = ['ACCEPTED', 'PICKED_UP'] as const;

/**
 * The single role through which this user relates to this order, or null if they may not see it.
 * This is the ownership check behind every order endpoint.
 */
export function relationToOrder(
  ctx: AuthContext,
  order: Pick<OrderWithDetail, 'customerId' | 'shopId' | 'warehouseId'> & { assignments: Array<{ partnerId: string; status: string }> },
): RoleCode | null {
  if (ctx.roles.includes('SUPER_ADMIN')) return 'SUPER_ADMIN';
  if (order.shopId && ctx.shopIds.includes(order.shopId)) return 'RETAILER';
  if (order.warehouseId && ctx.warehouseIds.includes(order.warehouseId)) {
    return ctx.roles.includes('WAREHOUSE_MANAGER') ? 'WAREHOUSE_MANAGER' : 'WAREHOUSE_STAFF';
  }
  if (order.assignments.some((a) => a.partnerId === ctx.userId && a.status !== 'REJECTED' && a.status !== 'REASSIGNED' && a.status !== 'CANCELLED')) {
    return 'DELIVERY_PARTNER';
  }
  if (order.customerId === ctx.userId) return 'CUSTOMER';
  if (ctx.roles.includes('SUPPORT_AGENT')) return 'SUPPORT_AGENT';
  return null;
}

export async function loadOrderFor(ctx: AuthContext, orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: orderDetailInclude });
  if (!order) throw notFound('Order');
  const relation = relationToOrder(ctx, order);
  if (!relation) throw notFound('Order'); // 404, not 403: do not reveal that the order exists
  return { order, relation };
}

export function assertRelation(relation: RoleCode, ...allowed: RoleCode[]) {
  if (!allowed.includes(relation)) throw forbidden('You cannot perform this action on this order');
}

export function sourceName(o: { shop: { name: string } | null; warehouse: { name: string } | null }) {
  return o.shop?.name ?? o.warehouse?.name ?? 'SANTHE';
}

export function toPaymentDTO(p: OrderWithDetail['payments'][number] | undefined): PaymentDTO | null {
  if (!p) return null;
  const m = p.paymentMethod;
  const verified = m?.ownershipStatus === 'APPROVED';
  return {
    id: p.id,
    type: p.type,
    status: p.status,
    amountPaise: p.amountPaise,
    receivedPaise: p.receivedPaise,
    customerReference: p.customerReference,
    merchant: m
      ? {
          id: m.id,
          provider: m.provider,
          merchantName: m.merchantName,
          upiId: m.upiId,
          qrImageUrl: m.qrImageUrl,
          ownershipStatus: m.ownershipStatus,
          isActive: m.isActive,
        }
      : null,
    upiIntentUrl:
      m?.upiId && verified
        ? `upi://pay?pa=${encodeURIComponent(m.upiId)}&pn=${encodeURIComponent(m.merchantName)}&am=${(p.amountPaise / 100).toFixed(2)}&cu=INR`
        : null,
    verifications: p.verifications.map((v) => ({
      id: v.id,
      action: v.action,
      actorName: v.actor.fullName,
      actorRole: v.actorRole,
      amountPaise: v.amountPaise,
      transactionRef: v.transactionRef,
      reason: v.reason,
      createdAt: v.createdAt.toISOString(),
    })),
  };
}

export function toOrderSummary(o: {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  paymentType: OrderDetailDTO['paymentType'];
  paymentStatus: OrderDetailDTO['paymentStatus'];
  sourceType: OrderDetailDTO['sourceType'];
  totalPaise: number;
  placedAt: Date;
  etaMinutes: number;
  shop: { name: string } | null;
  warehouse: { name: string } | null;
  customer?: { fullName: string } | null;
  _count?: { items: number };
  items?: unknown[];
}): OrderSummaryDTO {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    paymentType: o.paymentType,
    paymentStatus: o.paymentStatus,
    sourceType: o.sourceType,
    sourceName: sourceName(o),
    totalPaise: o.totalPaise,
    itemCount: o._count?.items ?? o.items?.length ?? 0,
    placedAt: o.placedAt.toISOString(),
    etaMinutes: o.etaMinutes,
    customerName: o.customer?.fullName,
  };
}

export function toOrderDetail(o: OrderWithDetail, relation: RoleCode, binLocations?: Map<string, string | null>): OrderDetailDTO {
  const activeAssignment = o.assignments.find((a) => (ACTIVE_ASSIGNMENT as readonly string[]).includes(a.status) || a.status === 'DELIVERED');
  const allowed = (Object.entries(ORDER_TRANSITIONS[o.status]) as Array<[OrderStatus, RoleCode[]]>)
    .filter(([to, roles]) => !DEDICATED.includes(to) && roles.includes(relation))
    .map(([to]) => to);
  const src = o.shop ?? o.warehouse!;
  const addr = o.addressSnapshot as unknown as AddressDTO;
  const isCustomer = relation === 'CUSTOMER';
  const showRiderPhone = ['RIDER_ASSIGNED', 'PICKED_UP', 'OUT_FOR_DELIVERY'].includes(o.status);

  return {
    ...toOrderSummary({ ...o, customer: o.customer }),
    // Riders and shops see the customer's phone only while they need it.
    contactPhone: isCustomer || relation === 'SUPER_ADMIN' || relation === 'SUPPORT_AGENT' || showRiderPhone ? o.contactPhone : '',
    items: o.items.map((i) => ({
      id: i.id,
      variantId: i.variantId,
      productName: i.productName,
      variantLabel: i.variantLabel,
      quantity: i.quantity,
      unitMrpPaise: i.unitMrpPaise,
      unitPricePaise: i.unitPricePaise,
      lineTotalPaise: i.lineTotalPaise,
      isUnavailable: i.isUnavailable,
      imageUrl: i.variant.product.images[0] ?? null,
      barcode: i.variant.barcode,
      binLocation: binLocations?.get(i.variantId) ?? null,
    })),
    address: addr,
    deliveryInstructions: o.deliveryInstructions,
    itemsTotalPaise: o.itemsTotalPaise,
    discountPaise: o.discountPaise,
    couponCode: o.couponCode,
    couponDiscountPaise: o.couponDiscountPaise,
    deliveryFeePaise: o.deliveryFeePaise,
    handlingFeePaise: o.handlingFeePaise,
    taxPaise: o.taxPaise,
    commissionPaise: isCustomer ? undefined : o.commissionPaise,
    distanceKm: o.distanceKm,
    prepMinutes: o.prepMinutes,
    cancelReason: o.cancelReason,
    timeline: o.statusHistory.map((h) => ({ status: h.toStatus, at: h.createdAt.toISOString(), note: h.note, actorRole: h.actorRole })),
    payment: toPaymentDTO(o.payments[0]),
    rider: activeAssignment
      ? {
          id: activeAssignment.partnerId,
          name: activeAssignment.partner.user.fullName,
          phone: showRiderPhone ? activeAssignment.partner.user.phone : null,
          vehicleNumber: activeAssignment.partner.vehicleNumber,
          lat: activeAssignment.partner.currentLat,
          lng: activeAssignment.partner.currentLng,
        }
      : null,
    source: { name: src.name, addressLine: src.addressLine, lat: src.lat, lng: src.lng, phone: o.shop?.phone ?? null },
    deliveryOtp: isCustomer && ['PICKED_UP', 'OUT_FOR_DELIVERY'].includes(o.status) ? deliveryOtpFor(o.id) : null,
    allowedTransitions: allowed,
    placedAt: iso(o.placedAt)!,
  };
}
