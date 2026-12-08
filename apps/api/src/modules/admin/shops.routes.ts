import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { APPROVAL_STATUSES, PERMISSIONS, SHOP_CATEGORIES, approvalDecisionSchema, paginationQuery } from '@santhe/shared';
import { auth, requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { iso, ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { notify } from '../notifications/notify.js';
import { idParam, param } from './admin.common.js';
import { canDecide, maskAccount, maskPan } from './admin.utils.js';

export const shopsRouter = Router();

const shopListQuery = paginationQuery.extend({
  status: z.enum(APPROVAL_STATUSES).optional(),
  category: z.enum(SHOP_CATEGORIES).optional(),
  zoneId: z.string().uuid().optional(),
});

shopsRouter.get('/shops', requirePermission(PERMISSIONS.SHOP_APPROVE), validate({ query: shopListQuery }), async (req, res) => {
  const q = query<z.infer<typeof shopListQuery>>(req);
  const where: Prisma.ShopWhereInput = { deletedAt: null };
  if (q.status) where.status = q.status;
  if (q.category) where.category = q.category;
  if (q.zoneId) where.zoneId = q.zoneId;
  if (q.q) {
    where.OR = [
      { name: { contains: q.q, mode: 'insensitive' } },
      { code: { contains: q.q, mode: 'insensitive' } },
      { phone: { contains: q.q } },
      { pincode: { startsWith: q.q } },
      { owner: { user: { fullName: { contains: q.q, mode: 'insensitive' } } } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.shop.findMany({
      where,
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      include: { owner: { include: { user: { select: { id: true, fullName: true, phone: true } } } }, zone: { select: { name: true } } },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.shop.count({ where }),
  ]);
  paged(
    res,
    rows.map((s) => ({
      id: s.id,
      code: s.code,
      name: s.name,
      nameKn: s.nameKn,
      category: s.category,
      status: s.status,
      isOpen: s.isOpen,
      ownerId: s.owner.user.id,
      ownerName: s.owner.user.fullName,
      ownerPhone: s.owner.user.phone,
      phone: s.phone,
      pincode: s.pincode,
      zoneName: s.zone?.name ?? null,
      commissionBps: s.commissionBps,
      rating: s.rating,
      photo: s.photos[0] ?? null,
      createdAt: s.createdAt.toISOString(),
      approvedAt: iso(s.approvedAt),
    })),
    q.page,
    q.pageSize,
    total,
  );
});

shopsRouter.get('/shops/:id', requirePermission(PERMISSIONS.SHOP_APPROVE), validate({ params: idParam }), async (req, res) => {
  const id = param(req, 'id');
  const s = await prisma.shop.findFirst({
    where: { id, deletedAt: null },
    include: {
      owner: { include: { user: { select: { id: true, fullName: true, phone: true, email: true, status: true } } } },
      zone: { select: { id: true, name: true } },
      merchantQrs: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' } },
      _count: { select: { inventory: true } },
    },
  });
  if (!s) throw notFound('Shop');
  const [delivered, approver, recentDecisions] = await Promise.all([
    prisma.order.aggregate({ where: { shopId: id, status: 'DELIVERED' }, _sum: { totalPaise: true, commissionPaise: true }, _count: true }),
    s.approvedById ? prisma.user.findUnique({ where: { id: s.approvedById }, select: { fullName: true } }) : null,
    prisma.auditLog.findMany({
      where: { entityType: 'Shop', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      include: { actor: { select: { fullName: true } } },
    }),
  ]);
  const p = s.owner;
  ok(res, {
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
    approvedAt: iso(s.approvedAt),
    approvedByName: approver?.fullName ?? null,
    createdAt: s.createdAt.toISOString(),
    owner: {
      id: p.user.id,
      fullName: p.user.fullName,
      phone: p.user.phone,
      email: p.user.email,
      status: p.user.status,
      businessName: p.businessName,
      gstin: p.gstin,
      pan: maskPan(p.pan),
      bank: { accountMasked: maskAccount(p.bankAccountNo), ifsc: p.bankIfsc, holder: p.bankHolder },
    },
    merchantQrs: s.merchantQrs.map((m) => ({
      id: m.id,
      provider: m.provider,
      merchantName: m.merchantName,
      upiId: m.upiId,
      qrImageUrl: m.qrImageUrl,
      ownershipStatus: m.ownershipStatus,
      isActive: m.isActive,
      verifiedAt: iso(m.verifiedAt),
      createdAt: m.createdAt.toISOString(),
    })),
    stats: {
      listedItems: s._count.inventory,
      deliveredOrders: delivered._count,
      gmvPaise: delivered._sum.totalPaise ?? 0,
      commissionPaise: delivered._sum.commissionPaise ?? 0,
    },
    history: recentDecisions.map((a) => ({ action: a.action, actorName: a.actor?.fullName ?? null, at: a.createdAt.toISOString(), after: a.after })),
  });
});

/** Approve / reject / suspend a shop. Approval grants the RETAILER role to the owner. */
shopsRouter.post('/shops/:id/decision', requirePermission(PERMISSIONS.SHOP_APPROVE), validate({ params: idParam, body: approvalDecisionSchema }), async (req, res) => {
  const ctx = auth(req);
  const id = param(req, 'id');
  const { decision, reason, commissionBps } = req.body as z.infer<typeof approvalDecisionSchema>;
  const shop = await tx(async (db) => {
    const s = await db.shop.findFirst({ where: { id, deletedAt: null } });
    if (!s) throw notFound('Shop');
    if (!canDecide(s.status, decision)) throw conflict(`A ${s.status.toLowerCase()} shop cannot be ${decision.toLowerCase()}`, 'INVALID_DECISION');
    const data: Prisma.ShopUpdateInput =
      decision === 'APPROVED'
        ? { status: 'APPROVED', approvedAt: new Date(), approvedById: ctx.userId, rejectionReason: null, ...(commissionBps !== undefined ? { commissionBps } : {}) }
        : { status: decision, rejectionReason: reason ?? null, isOpen: false };
    const updated = await db.shop.update({ where: { id }, data });
    if (decision === 'APPROVED') {
      const role = await db.role.findUniqueOrThrow({ where: { code: 'RETAILER' } });
      await db.userRole.upsert({
        where: { userId_roleId: { userId: s.ownerId, roleId: role.id } },
        update: {},
        create: { userId: s.ownerId, roleId: role.id, grantedBy: ctx.userId },
      });
    }
    await audit(
      {
        req,
        action: `SHOP_${decision}`,
        entityType: 'Shop',
        entityId: id,
        before: { status: s.status, commissionBps: s.commissionBps, isOpen: s.isOpen },
        after: { status: decision, reason: reason ?? null, commissionBps: updated.commissionBps, isOpen: updated.isOpen },
      },
      db,
    );
    return updated;
  });
  const copy = {
    APPROVED: ['Your shop is approved', `${shop.name} is now live on SANTHE. Open your shop to start receiving orders.`],
    REJECTED: ['Shop application not approved', `${shop.name}: ${reason ?? ''}`],
    SUSPENDED: ['Shop suspended', `${shop.name} has been suspended: ${reason ?? ''}`],
  }[decision];
  void notify(shop.ownerId, 'SHOP_DECISION', copy[0]!, copy[1]!, { shopId: shop.id, decision, url: '/retailer' });
  ok(res, { id: shop.id, status: shop.status, commissionBps: shop.commissionBps, rejectionReason: shop.rejectionReason, isOpen: shop.isOpen });
});

const commissionBody = z.object({
  commissionBps: z.number().int().min(0).max(5000).nullable(),
  reason: z.string().trim().min(5).max(500),
});

/** Per-shop commission override (null = use category rates). */
shopsRouter.patch(
  '/shops/:id/commission',
  requirePermission(PERMISSIONS.SETTLEMENT_MANAGE, PERMISSIONS.SHOP_APPROVE),
  validate({ params: idParam, body: commissionBody }),
  async (req, res) => {
    const id = param(req, 'id');
    const { commissionBps, reason } = req.body as z.infer<typeof commissionBody>;
    const updated = await tx(async (db) => {
      const s = await db.shop.findFirst({ where: { id, deletedAt: null } });
      if (!s) throw notFound('Shop');
      const u = await db.shop.update({ where: { id }, data: { commissionBps } });
      await audit({ req, action: 'SHOP_COMMISSION_CHANGED', entityType: 'Shop', entityId: id, before: { commissionBps: s.commissionBps }, after: { commissionBps, reason } }, db);
      return u;
    });
    ok(res, { id: updated.id, commissionBps: updated.commissionBps });
  },
);

// ── Merchant QR ownership verification ──

const qrListQuery = paginationQuery.extend({
  status: z.enum(APPROVAL_STATUSES).optional(),
  ownerType: z.enum(['SHOP', 'WAREHOUSE']).optional(),
});

shopsRouter.get('/merchant-qrs', requirePermission(PERMISSIONS.SHOP_APPROVE, PERMISSIONS.PAYMENT_RECONCILE), validate({ query: qrListQuery }), async (req, res) => {
  const q = query<z.infer<typeof qrListQuery>>(req);
  const where: Prisma.PaymentMethodWhereInput = { deletedAt: null };
  if (q.status) where.ownershipStatus = q.status;
  if (q.ownerType) where.ownerType = q.ownerType;
  if (q.q) {
    where.OR = [
      { merchantName: { contains: q.q, mode: 'insensitive' } },
      { upiId: { contains: q.q, mode: 'insensitive' } },
      { shop: { name: { contains: q.q, mode: 'insensitive' } } },
      { warehouse: { name: { contains: q.q, mode: 'insensitive' } } },
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.paymentMethod.findMany({
      where,
      orderBy: [{ ownershipStatus: 'asc' }, { createdAt: 'desc' }],
      include: { shop: { select: { id: true, name: true, ownerId: true } }, warehouse: { select: { id: true, name: true } } },
      ...pageArgs(q.page, q.pageSize),
    }),
    prisma.paymentMethod.count({ where }),
  ]);
  const verifierIds = [...new Set(rows.map((r) => r.verifiedById).filter((v): v is string => !!v))];
  const verifiers = new Map((await prisma.user.findMany({ where: { id: { in: verifierIds } }, select: { id: true, fullName: true } })).map((u) => [u.id, u.fullName]));
  paged(
    res,
    rows.map((m) => ({
      id: m.id,
      ownerType: m.ownerType,
      shopId: m.shopId,
      warehouseId: m.warehouseId,
      ownerName: m.shop?.name ?? m.warehouse?.name ?? '',
      provider: m.provider,
      merchantName: m.merchantName,
      upiId: m.upiId,
      qrImageUrl: m.qrImageUrl,
      ownershipStatus: m.ownershipStatus,
      isActive: m.isActive,
      verifiedByName: m.verifiedById ? verifiers.get(m.verifiedById) ?? null : null,
      verifiedAt: iso(m.verifiedAt),
      createdAt: m.createdAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
});

const qrDecisionBody = z
  .object({ decision: z.enum(['APPROVED', 'REJECTED']), reason: z.string().trim().max(500).optional() })
  .refine((v) => v.decision === 'APPROVED' || (v.reason && v.reason.length >= 5), { message: 'A reason is required', path: ['reason'] });

/** Verifies that a QR really belongs to the merchant before customers are shown it. */
shopsRouter.post(
  '/merchant-qrs/:id/decision',
  requirePermission(PERMISSIONS.SHOP_APPROVE),
  validate({ params: idParam, body: qrDecisionBody }),
  async (req, res) => {
    const ctx = auth(req);
    const id = param(req, 'id');
    const { decision, reason } = req.body as z.infer<typeof qrDecisionBody>;
    const qr = await tx(async (db) => {
      const m = await db.paymentMethod.findFirst({ where: { id, deletedAt: null }, include: { shop: { select: { ownerId: true, name: true } } } });
      if (!m) throw notFound('Merchant QR');
      if (m.ownershipStatus === decision) throw conflict(`This QR is already ${decision.toLowerCase()}`, 'NO_CHANGE');
      const u = await db.paymentMethod.update({
        where: { id },
        data: { ownershipStatus: decision, verifiedById: ctx.userId, verifiedAt: new Date(), ...(decision === 'REJECTED' ? { isActive: false } : {}) },
      });
      await audit(
        { req, action: `MERCHANT_QR_${decision}`, entityType: 'PaymentMethod', entityId: id, before: { ownershipStatus: m.ownershipStatus, isActive: m.isActive }, after: { ownershipStatus: decision, reason: reason ?? null, isActive: u.isActive } },
        db,
      );
      return { ...u, shop: m.shop };
    });
    if (qr.shop) {
      void notify(
        qr.shop.ownerId,
        'SHOP_DECISION',
        decision === 'APPROVED' ? 'Payment QR verified' : 'Payment QR not verified',
        decision === 'APPROVED' ? `${qr.merchantName} QR is verified. Customers can now pay by UPI.` : `${qr.merchantName}: ${reason ?? ''}`,
        { paymentMethodId: qr.id, url: '/retailer/payments' },
      );
    }
    ok(res, { id: qr.id, ownershipStatus: qr.ownershipStatus, isActive: qr.isActive, verifiedAt: iso(qr.verifiedAt) });
  },
);
