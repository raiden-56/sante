import type { Request } from 'express';
import type { OrderStatus, PaymentStatus, Prisma } from '@prisma/client';
import {
  ACTIVE_ORDER_STATUSES,
  type MerchantQrDTO,
  type OrderSummaryDTO,
  type SeriesPoint,
  type ShopRegistrationInput,
} from '@santhe/shared';
import { prisma, tx as transaction } from '../../lib/prisma.js';
import { audit } from '../../lib/audit.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { randomCode } from '../../lib/http.js';
import type { AuthContext } from '../../middleware/auth.js';
import { findZoneForPoint } from '../locations/zone.service.js';
import { adminRecipients, notify } from '../notifications/notify.js';
import { toOrderSummary } from '../orders/order.mapper.js';
import { addDays, dailySeries, firstName, istDayStart } from './report.utils.js';

// ───────────────────────────── Registration ─────────────────────────────

export interface ApplicationDTO {
  id: string;
  code: string;
  name: string;
  nameKn: string | null;
  category: string;
  status: string;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
  approvedAt: string | null;
  zoneName: string | null;
  /** Everything needed to pre-fill the wizard when resubmitting after a rejection. */
  form: Omit<ShopRegistrationInput, 'bankAccountNo'> & { bankAccountNo: string };
}

function mask(v: string | null | undefined) {
  if (!v) return '';
  return v.length <= 4 ? v : `${'•'.repeat(Math.max(0, v.length - 4))}${v.slice(-4)}`;
}

/**
 * Any signed-in user may apply. Creates/updates the RetailerProfile (bank details) and a PENDING shop.
 * Does not grant the RETAILER role – admin approval does.
 */
export async function registerShop(ctx: AuthContext, input: ShopRegistrationInput, req?: Request, existingShopId?: string) {
  const zone = await findZoneForPoint({ lat: input.lat, lng: input.lng });
  if (!zone) throw unprocessable('This location is outside every SANTHE service area in Gadag district', 'OUT_OF_SERVICE_AREA');

  const shop = await transaction(async (tx) => {
    await tx.retailerProfile.upsert({
      where: { userId: ctx.userId },
      create: {
        userId: ctx.userId,
        businessName: input.businessName ?? input.shopName,
        gstin: input.gstin || null,
        bankAccountNo: input.bankAccountNo,
        bankIfsc: input.bankIfsc,
        bankHolder: input.bankHolder,
      },
      update: {
        businessName: input.businessName ?? input.shopName,
        gstin: input.gstin || null,
        bankAccountNo: input.bankAccountNo,
        bankIfsc: input.bankIfsc,
        bankHolder: input.bankHolder,
      },
    });

    const data = {
      name: input.shopName,
      nameKn: input.shopNameKn ?? null,
      category: input.category,
      phone: input.phone,
      email: input.email ?? null,
      addressLine: input.addressLine,
      pincode: input.pincode,
      lat: input.lat,
      lng: input.lng,
      zoneId: zone.id,
      serviceRadiusKm: input.serviceRadiusKm,
      photos: input.photos,
      licences: input.licences as Prisma.InputJsonValue,
      openingTime: input.openingTime,
      closingTime: input.closingTime,
      status: 'PENDING' as const,
      rejectionReason: null,
    };

    if (existingShopId) {
      const current = await tx.shop.findFirst({ where: { id: existingShopId, ownerId: ctx.userId, deletedAt: null } });
      if (!current) throw notFound('Application');
      if (!['PENDING', 'REJECTED', 'DRAFT'].includes(current.status)) {
        throw conflict('This shop is already approved. Change its settings from the shop dashboard.', 'ALREADY_APPROVED');
      }
      const updated = await tx.shop.update({ where: { id: current.id }, data });
      await audit({ req, action: 'SHOP_RESUBMITTED', entityType: 'Shop', entityId: updated.id, before: { status: current.status, rejectionReason: current.rejectionReason }, after: { status: 'PENDING', ownerName: input.ownerName } }, tx);
      return updated;
    }

    const pending = await tx.shop.count({ where: { ownerId: ctx.userId, status: 'PENDING', deletedAt: null } });
    if (pending >= 3) throw conflict('You already have applications waiting for review', 'TOO_MANY_PENDING');

    let code = randomCode('SHP');
    while (await tx.shop.findUnique({ where: { code }, select: { id: true } })) code = randomCode('SHP');
    const created = await tx.shop.create({ data: { ...data, code, ownerId: ctx.userId, isOpen: false } });
    await audit({ req, action: 'SHOP_REGISTERED', entityType: 'Shop', entityId: created.id, after: { code, name: created.name, zoneId: zone.id, ownerName: input.ownerName } }, tx);
    return created;
  });

  void adminRecipients().then((ids) =>
    notify(ids, 'RETAILER_APPROVAL', existingShopId ? 'Shop application resubmitted' : 'New shop application', `${shop.name} (${zone.location.name}) is waiting for approval.`, {
      shopId: shop.id,
      url: `/admin/approvals`,
    }),
  );
  return shop;
}

export async function myApplications(ctx: AuthContext): Promise<ApplicationDTO[]> {
  const [shops, profile, user] = await Promise.all([
    prisma.shop.findMany({ where: { ownerId: ctx.userId, deletedAt: null }, orderBy: { createdAt: 'desc' }, include: { zone: { select: { name: true } } } }),
    prisma.retailerProfile.findUnique({ where: { userId: ctx.userId } }),
    prisma.user.findUnique({ where: { id: ctx.userId }, select: { fullName: true } }),
  ]);
  return shops.map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    nameKn: s.nameKn,
    category: s.category,
    status: s.status,
    rejectionReason: s.rejectionReason,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
    approvedAt: s.approvedAt?.toISOString() ?? null,
    zoneName: s.zone?.name ?? null,
    form: {
      ownerName: user?.fullName ?? '',
      shopName: s.name,
      shopNameKn: s.nameKn,
      phone: s.phone,
      email: s.email,
      category: s.category,
      addressLine: s.addressLine,
      pincode: s.pincode,
      lat: s.lat,
      lng: s.lng,
      photos: s.photos,
      businessName: profile?.businessName ?? null,
      gstin: profile?.gstin ?? null,
      licences: (Array.isArray(s.licences) ? s.licences : []) as ShopRegistrationInput['licences'],
      // The full account number is never sent back; the wizard asks for it again on resubmission.
      bankAccountNo: '',
      bankIfsc: profile?.bankIfsc ?? '',
      bankHolder: profile?.bankHolder ?? '',
      serviceRadiusKm: s.serviceRadiusKm,
      openingTime: s.openingTime,
      closingTime: s.closingTime,
    },
  }));
}

// ───────────────────────────── Shops & settings ─────────────────────────────

export async function myShops(ctx: AuthContext) {
  const shops = await prisma.shop.findMany({
    where: { id: { in: ctx.shopIds }, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: { id: true, code: true, name: true, nameKn: true, category: true, status: true, isOpen: true, photos: true, addressLine: true },
  });
  return shops.map((s) => ({ ...s, photo: s.photos[0] ?? null, photos: undefined }));
}

export async function getShop(shopId: string) {
  const s = await prisma.shop.findFirst({
    where: { id: shopId, deletedAt: null },
    include: { zone: { select: { id: true, name: true } }, owner: { select: { bankAccountNo: true, bankIfsc: true, bankHolder: true, gstin: true, businessName: true } } },
  });
  if (!s) throw notFound('Shop');
  return {
    id: s.id,
    code: s.code,
    name: s.name,
    nameKn: s.nameKn,
    category: s.category,
    description: s.description,
    phone: s.phone,
    email: s.email,
    addressLine: s.addressLine,
    pincode: s.pincode,
    lat: s.lat,
    lng: s.lng,
    zone: s.zone,
    serviceRadiusKm: s.serviceRadiusKm,
    photos: s.photos,
    licences: s.licences,
    status: s.status,
    rejectionReason: s.rejectionReason,
    isOpen: s.isOpen,
    openingTime: s.openingTime,
    closingTime: s.closingTime,
    avgPrepMinutes: s.avgPrepMinutes,
    commissionBps: s.commissionBps,
    rating: s.rating,
    ratingCount: s.ratingCount,
    approvedAt: s.approvedAt?.toISOString() ?? null,
    bank: { holder: s.owner.bankHolder, ifsc: s.owner.bankIfsc, accountMasked: mask(s.owner.bankAccountNo), gstin: s.owner.gstin, businessName: s.owner.businessName },
  };
}

export async function updateShopSettings(
  ctx: AuthContext,
  shopId: string,
  input: { isOpen?: boolean; openingTime?: string; closingTime?: string; avgPrepMinutes?: number; serviceRadiusKm?: number; description?: string },
  req?: Request,
) {
  await transaction(async (tx) => {
    const before = await tx.shop.findFirst({ where: { id: shopId, deletedAt: null } });
    if (!before) throw notFound('Shop');
    if (input.isOpen === true && before.status !== 'APPROVED') {
      throw conflict('The shop can open for orders once SANTHE has approved it', 'SHOP_NOT_APPROVED');
    }
    const after = await tx.shop.update({ where: { id: shopId }, data: input });
    const pick = (s: typeof before) => ({
      isOpen: s.isOpen,
      openingTime: s.openingTime,
      closingTime: s.closingTime,
      avgPrepMinutes: s.avgPrepMinutes,
      serviceRadiusKm: s.serviceRadiusKm,
      description: s.description,
    });
    await audit({ req, actorId: ctx.userId, action: input.isOpen !== undefined && input.isOpen !== before.isOpen ? (input.isOpen ? 'SHOP_OPENED' : 'SHOP_CLOSED') : 'SHOP_SETTINGS_UPDATED', entityType: 'Shop', entityId: shopId, before: pick(before), after: pick(after) }, tx);
  });
  return getShop(shopId);
}

// ───────────────────────────── Dashboard ─────────────────────────────

const OPEN_STATUSES: OrderStatus[] = ['CANCELLED', 'REJECTED'];
const net = (o: { itemsTotalPaise: number; couponDiscountPaise: number }) => Math.max(0, o.itemsTotalPaise - o.couponDiscountPaise);

export async function shopDashboard(shopId: string) {
  const today = istDayStart();
  const since = addDays(today, -13);
  const thirtyDays = addDays(today, -29);

  const [todayOrders, pending, completed, revenueAgg, commissionAgg, unsettled, recent, best, lowStock, lowCount, outCount, awaitingPayment] = await Promise.all([
    prisma.order.findMany({ where: { shopId, placedAt: { gte: today } }, select: { status: true, itemsTotalPaise: true, couponDiscountPaise: true } }),
    prisma.order.count({ where: { shopId, status: { in: ['PLACED', 'ACCEPTED', 'PREPARING'] } } }),
    prisma.order.count({ where: { shopId, status: 'DELIVERED' } }),
    prisma.order.aggregate({ where: { shopId, status: 'DELIVERED' }, _sum: { itemsTotalPaise: true, couponDiscountPaise: true } }),
    prisma.commission.aggregate({ where: { shopId }, _sum: { amountPaise: true } }),
    prisma.commission.findMany({
      where: { shopId, settlementId: null },
      select: { basePaise: true, amountPaise: true, order: { select: { refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } } } } },
    }),
    prisma.order.findMany({
      where: { shopId, placedAt: { gte: since }, status: { notIn: OPEN_STATUSES } },
      select: { placedAt: true, itemsTotalPaise: true, couponDiscountPaise: true },
    }),
    prisma.orderItem.groupBy({
      by: ['variantId', 'productName', 'variantLabel'],
      where: { isUnavailable: false, order: { shopId, status: 'DELIVERED', deliveredAt: { gte: thirtyDays } } },
      _sum: { quantity: true, lineTotalPaise: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 5,
    }),
    prisma.shopInventory.findMany({
      where: { shopId, isListed: true, availableQty: { lte: prisma.shopInventory.fields.lowStockAt }, variant: { deletedAt: null } },
      orderBy: { availableQty: 'asc' },
      take: 8,
      select: { variantId: true, availableQty: true, lowStockAt: true, variant: { select: { sku: true, label: true, product: { select: { name: true } } } } },
    }),
    prisma.shopInventory.count({ where: { shopId, isListed: true, availableQty: { lte: prisma.shopInventory.fields.lowStockAt } } }),
    prisma.shopInventory.count({ where: { shopId, isListed: true, availableQty: 0 } }),
    prisma.order.count({ where: { shopId, paymentType: 'UPI_QR', paymentStatus: { in: ['AWAITING_VERIFICATION', 'PARTIALLY_PAID'] }, status: { notIn: OPEN_STATUSES } } }),
  ]);

  const valid = todayOrders.filter((o) => !OPEN_STATUSES.includes(o.status));
  const unsettledGross = unsettled.reduce((s, c) => s + c.basePaise, 0);
  const unsettledCommission = unsettled.reduce((s, c) => s + c.amountPaise, 0);
  const unsettledRefunds = unsettled.reduce((s, c) => s + c.order.refunds.reduce((a, r) => a + r.amountPaise, 0), 0);

  return {
    today: {
      salesPaise: valid.reduce((s, o) => s + net(o), 0),
      orders: valid.length,
      cancelled: todayOrders.length - valid.length,
    },
    pendingOrders: pending,
    completedOrders: completed,
    totalRevenuePaise: Math.max(0, (revenueAgg._sum.itemsTotalPaise ?? 0) - (revenueAgg._sum.couponDiscountPaise ?? 0)),
    platformCommissionPaise: commissionAgg._sum.amountPaise ?? 0,
    estimatedSettlementPaise: unsettledGross - unsettledCommission - unsettledRefunds,
    unsettledOrders: unsettled.length,
    awaitingPaymentVerification: awaitingPayment,
    lowStockCount: lowCount,
    outOfStockCount: outCount,
    bestSellers: best.map((b) => ({
      variantId: b.variantId,
      productName: b.productName,
      variantLabel: b.variantLabel,
      quantity: b._sum.quantity ?? 0,
      revenuePaise: b._sum.lineTotalPaise ?? 0,
    })),
    lowStock: lowStock.map((l) => ({
      variantId: l.variantId,
      productName: l.variant.product.name,
      variantLabel: l.variant.label,
      sku: l.variant.sku,
      availableQty: l.availableQty,
      lowStockAt: l.lowStockAt,
    })),
    salesSeries: dailySeries(recent, (o) => o.placedAt, net, 14) as SeriesPoint[],
    ordersSeries: dailySeries(recent, (o) => o.placedAt, () => 1, 14) as SeriesPoint[],
  };
}

// ───────────────────────────── Orders ─────────────────────────────

export interface ShopOrderQuery {
  page: number;
  pageSize: number;
  q?: string;
  status?: OrderStatus;
  statuses?: OrderStatus[];
  scope?: 'active' | 'completed' | 'cancelled';
  from?: Date;
  to?: Date;
}

export function orderWhere(base: Prisma.OrderWhereInput, q: Omit<ShopOrderQuery, 'page' | 'pageSize'>): Prisma.OrderWhereInput {
  const where: Prisma.OrderWhereInput = { ...base };
  if (q.statuses?.length) where.status = { in: q.statuses };
  else if (q.status) where.status = q.status;
  else if (q.scope === 'active') where.status = { in: ACTIVE_ORDER_STATUSES };
  else if (q.scope === 'completed') where.status = 'DELIVERED';
  else if (q.scope === 'cancelled') where.status = { in: ['CANCELLED', 'REJECTED'] };
  if (q.from || q.to) where.placedAt = { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) };
  if (q.q) where.orderNumber = { contains: q.q.toUpperCase() };
  return where;
}

export async function listShopOrders(shopId: string, q: ShopOrderQuery): Promise<{ rows: OrderSummaryDTO[]; total: number }> {
  const where = orderWhere({ shopId }, q);
  const active = q.statuses?.every((s) => ACTIVE_ORDER_STATUSES.includes(s)) || q.scope === 'active';
  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      // Active queues are worked oldest-first; history is newest-first.
      orderBy: { placedAt: active ? 'asc' : 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      include: {
        shop: { select: { name: true } },
        warehouse: { select: { name: true } },
        customer: { select: { fullName: true } },
        _count: { select: { items: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);
  return {
    rows: rows.map((o) => toOrderSummary({ ...o, customer: { fullName: firstName(o.customer.fullName) } })),
    total,
  };
}

/** Badge counts for the order board tabs. */
export async function orderCounts(base: Prisma.OrderWhereInput) {
  const grouped = await prisma.order.groupBy({ by: ['status'], where: { ...base, status: { in: ACTIVE_ORDER_STATUSES } }, _count: { _all: true } });
  const counts: Partial<Record<OrderStatus, number>> = {};
  for (const g of grouped) counts[g.status] = g._count._all;
  return counts;
}

// ───────────────────────────── Merchant QR ─────────────────────────────

export function toQrDTO(m: {
  id: string;
  provider: MerchantQrDTO['provider'];
  merchantName: string;
  upiId: string | null;
  qrImageUrl: string;
  ownershipStatus: MerchantQrDTO['ownershipStatus'];
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
  verifiedAt: Date | null;
}) {
  return {
    id: m.id,
    provider: m.provider,
    merchantName: m.merchantName,
    upiId: m.upiId,
    qrImageUrl: m.qrImageUrl,
    ownershipStatus: m.ownershipStatus,
    isActive: m.isActive,
    createdAt: m.createdAt.toISOString(),
    updatedAt: m.updatedAt.toISOString(),
    verifiedAt: m.verifiedAt?.toISOString() ?? null,
  };
}

type QrOwner = { ownerType: 'SHOP'; shopId: string } | { ownerType: 'WAREHOUSE'; warehouseId: string };

const ownerWhere = (o: QrOwner) => (o.ownerType === 'SHOP' ? { shopId: o.shopId } : { warehouseId: o.warehouseId });

export async function listQrs(owner: QrOwner) {
  const rows = await prisma.paymentMethod.findMany({ where: { ...ownerWhere(owner), deletedAt: null }, orderBy: { updatedAt: 'desc' } });
  // The checkout uses the most recently updated active APPROVED QR (see order.service activeMerchantQr).
  const inUse = rows.find((r) => r.isActive && r.ownershipStatus === 'APPROVED')?.id ?? null;
  return rows.map((r) => ({ ...toQrDTO(r), inUseAtCheckout: r.id === inUse }));
}

export async function createQr(
  ctx: AuthContext,
  owner: QrOwner,
  input: { provider: MerchantQrDTO['provider']; merchantName: string; upiId?: string | null; qrImageUrl: string },
  ownerLabel: string,
  req?: Request,
) {
  const active = await prisma.paymentMethod.count({ where: { ...ownerWhere(owner), deletedAt: null } });
  if (active >= 10) throw conflict('Remove an old QR before adding another', 'TOO_MANY_QRS');
  const qr = await transaction(async (tx) => {
    const created = await tx.paymentMethod.create({
      data: {
        ownerType: owner.ownerType,
        ...ownerWhere(owner),
        provider: input.provider,
        merchantName: input.merchantName,
        upiId: input.upiId ?? null,
        qrImageUrl: input.qrImageUrl,
        isActive: true,
        ownershipStatus: 'PENDING',
      },
    });
    await audit({ req, actorId: ctx.userId, action: 'MERCHANT_QR_SUBMITTED', entityType: 'PaymentMethod', entityId: created.id, after: { ...input, ownershipDeclaration: true } }, tx);
    return created;
  });
  void adminRecipients().then((ids) =>
    notify(ids, 'RETAILER_APPROVAL', 'Merchant QR to verify', `${ownerLabel} uploaded a ${input.provider.replace(/_/g, ' ').toLowerCase()} QR (${input.merchantName}).`, {
      paymentMethodId: qr.id,
      url: '/admin/payments',
    }),
  );
  return toQrDTO(qr);
}

export async function updateQr(ctx: AuthContext, owner: QrOwner, qrId: string, patch: { isActive?: boolean; delete?: boolean }, req?: Request) {
  return transaction(async (tx) => {
    const before = await tx.paymentMethod.findFirst({ where: { id: qrId, ...ownerWhere(owner), deletedAt: null } });
    if (!before) throw notFound('QR code');
    const data = patch.delete ? { isActive: false, deletedAt: new Date() } : { isActive: patch.isActive ?? before.isActive };
    const after = await tx.paymentMethod.update({ where: { id: qrId }, data });
    await audit(
      {
        req,
        actorId: ctx.userId,
        action: patch.delete ? 'MERCHANT_QR_DELETED' : after.isActive ? 'MERCHANT_QR_ACTIVATED' : 'MERCHANT_QR_DEACTIVATED',
        entityType: 'PaymentMethod',
        entityId: qrId,
        before: { isActive: before.isActive },
        after: { isActive: after.isActive, deleted: !!patch.delete },
      },
      tx,
    );
    return toQrDTO(after);
  });
}

// ───────────────────────────── Payments ─────────────────────────────

export async function listPayments(base: Prisma.OrderWhereInput, q: { page: number; pageSize: number; status?: PaymentStatus }) {
  const where: Prisma.OrderWhereInput = {
    ...base,
    paymentType: 'UPI_QR',
    ...(q.status
      ? { paymentStatus: q.status }
      : { paymentStatus: { in: ['PENDING', 'AWAITING_VERIFICATION', 'PARTIALLY_PAID', 'DISPUTED'] }, status: { notIn: ['CANCELLED', 'REJECTED'] } }),
  };
  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { placedAt: 'asc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: {
        id: true,
        orderNumber: true,
        status: true,
        paymentStatus: true,
        paymentType: true,
        totalPaise: true,
        placedAt: true,
        customer: { select: { fullName: true } },
        payments: { orderBy: { createdAt: 'desc' }, take: 1, select: { amountPaise: true, receivedPaise: true, customerReference: true, updatedAt: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);
  return {
    rows: rows.map((o) => ({
      orderId: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      paymentStatus: o.paymentStatus,
      paymentType: o.paymentType,
      totalPaise: o.totalPaise,
      amountPaise: o.payments[0]?.amountPaise ?? o.totalPaise,
      receivedPaise: o.payments[0]?.receivedPaise ?? 0,
      customerReference: o.payments[0]?.customerReference ?? null,
      customerName: firstName(o.customer.fullName),
      placedAt: o.placedAt.toISOString(),
      updatedAt: o.payments[0]?.updatedAt.toISOString() ?? null,
    })),
    total,
  };
}

// ───────────────────────────── Earnings & settlements ─────────────────────────────

export async function listSettlements(shopId: string, page: number, pageSize: number) {
  const where = { shopId };
  const [rows, total] = await Promise.all([
    prisma.retailerSettlement.findMany({ where, orderBy: { periodStart: 'desc' }, skip: (page - 1) * pageSize, take: pageSize, include: { _count: { select: { commissions: true } } } }),
    prisma.retailerSettlement.count({ where }),
  ]);
  return {
    rows: rows.map((s) => ({
      id: s.id,
      periodStart: s.periodStart.toISOString(),
      periodEnd: s.periodEnd.toISOString(),
      grossPaise: s.grossPaise,
      commissionPaise: s.commissionPaise,
      adjustmentsPaise: s.adjustmentsPaise,
      netPaise: s.netPaise,
      status: s.status,
      reference: s.reference,
      paidAt: s.paidAt?.toISOString() ?? null,
      orderCount: s._count.commissions,
      createdAt: s.createdAt.toISOString(),
    })),
    total,
  };
}

/** Earnings over [from, to) by delivery date, from the commission ledger (one row per delivered shop order). */
export async function shopEarnings(shopId: string, from: Date, to: Date) {
  const [rows, unsettled, paidAgg] = await Promise.all([
    prisma.commission.findMany({
      where: { shopId, order: { deliveredAt: { gte: from, lt: to } } },
      select: {
        basePaise: true,
        amountPaise: true,
        settlementId: true,
        order: { select: { deliveredAt: true, refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } } } },
      },
    }),
    prisma.commission.findMany({
      where: { shopId, settlementId: null },
      select: { basePaise: true, amountPaise: true, order: { select: { refunds: { where: { status: 'PROCESSED' }, select: { amountPaise: true } } } } },
    }),
    prisma.retailerSettlement.aggregate({ where: { shopId, status: 'PAID' }, _sum: { netPaise: true } }),
  ]);
  const refundsOf = (r: { order: { refunds: Array<{ amountPaise: number }> } }) => r.order.refunds.reduce((s, x) => s + x.amountPaise, 0);
  const gross = rows.reduce((s, r) => s + r.basePaise, 0);
  const commission = rows.reduce((s, r) => s + r.amountPaise, 0);
  const refunds = rows.reduce((s, r) => s + refundsOf(r), 0);
  const days = Math.min(366, Math.max(1, Math.ceil((to.getTime() - from.getTime()) / 86_400_000)));
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    orders: rows.length,
    grossPaise: gross,
    commissionPaise: commission,
    refundsPaise: refunds,
    netPaise: gross - commission - refunds,
    unsettledPaise: unsettled.reduce((s, r) => s + r.basePaise - r.amountPaise - refundsOf(r), 0),
    unsettledOrders: unsettled.length,
    paidOutPaise: paidAgg._sum.netPaise ?? 0,
    series: dailySeries(
      rows.filter((r) => r.order.deliveredAt),
      (r) => r.order.deliveredAt!,
      (r) => r.basePaise - r.amountPaise - refundsOf(r),
      days,
      new Date(to.getTime() - 1),
    ),
  };
}

export async function salesReportRows(base: Prisma.OrderWhereInput, from: Date, to: Date) {
  const orders = await prisma.order.findMany({
    where: { ...base, placedAt: { gte: from, lt: to } },
    orderBy: { placedAt: 'asc' },
    take: 20_000,
    select: {
      orderNumber: true,
      placedAt: true,
      deliveredAt: true,
      status: true,
      paymentType: true,
      paymentStatus: true,
      itemsTotalPaise: true,
      couponDiscountPaise: true,
      deliveryFeePaise: true,
      totalPaise: true,
      commissionPaise: true,
      _count: { select: { items: true } },
    },
  });
  const rupees = (p: number) => (p / 100).toFixed(2);
  return orders.map((o) => ({
    order_number: o.orderNumber,
    placed_at: o.placedAt.toISOString(),
    delivered_at: o.deliveredAt?.toISOString() ?? '',
    status: o.status,
    payment_type: o.paymentType,
    payment_status: o.paymentStatus,
    items: o._count.items,
    items_total: rupees(o.itemsTotalPaise),
    coupon_discount: rupees(o.couponDiscountPaise),
    delivery_fee: rupees(o.deliveryFeePaise),
    order_total: rupees(o.totalPaise),
    commission: rupees(o.status === 'DELIVERED' ? o.commissionPaise : 0),
    shop_net: rupees(o.status === 'DELIVERED' ? Math.max(0, o.itemsTotalPaise - o.couponDiscountPaise) - o.commissionPaise : 0),
  }));
}
