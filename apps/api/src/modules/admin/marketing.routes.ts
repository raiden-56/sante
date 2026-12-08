import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { PERMISSIONS, couponSchema, paginationQuery } from '@santhe/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, pageArgs, paged, query } from '../../lib/http.js';
import { prisma, tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { boolQuery, idParam, param, reasonBody } from './admin.common.js';
import { couponProblems } from './admin.utils.js';

export const marketingRouter = Router();
const canManage = requirePermission(PERMISSIONS.COUPON_MANAGE);

type CouponInput = z.infer<typeof couponSchema>;

const couponListQuery = paginationQuery.extend({ active: boolQuery, state: z.enum(['live', 'scheduled', 'expired']).optional() });

marketingRouter.get('/coupons', canManage, validate({ query: couponListQuery }), async (req, res) => {
  const q = query<z.infer<typeof couponListQuery>>(req);
  const now = new Date();
  const where: Prisma.CouponWhereInput = { deletedAt: null };
  if (q.active !== undefined) where.isActive = q.active;
  if (q.state === 'live') Object.assign(where, { startsAt: { lte: now }, endsAt: { gte: now } });
  if (q.state === 'scheduled') where.startsAt = { gt: now };
  if (q.state === 'expired') where.endsAt = { lt: now };
  if (q.q) where.OR = [{ code: { contains: q.q.toUpperCase() } }, { description: { contains: q.q, mode: 'insensitive' } }];
  const [rows, total] = await Promise.all([
    prisma.coupon.findMany({ where, orderBy: [{ isActive: 'desc' }, { endsAt: 'desc' }], ...pageArgs(q.page, q.pageSize) }),
    prisma.coupon.count({ where }),
  ]);
  const shopIds = [...new Set(rows.map((r) => r.shopId).filter((v): v is string => !!v))];
  const shops = new Map((await prisma.shop.findMany({ where: { id: { in: shopIds } }, select: { id: true, name: true } })).map((s) => [s.id, s.name]));
  paged(
    res,
    rows.map((c) => ({
      ...c,
      shopName: c.shopId ? shops.get(c.shopId) ?? null : null,
      state: c.startsAt > now ? 'scheduled' : c.endsAt < now ? 'expired' : 'live',
      startsAt: c.startsAt.toISOString(),
      endsAt: c.endsAt.toISOString(),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
    })),
    q.page,
    q.pageSize,
    total,
  );
});

marketingRouter.post('/coupons', canManage, validate({ body: couponSchema }), async (req, res) => {
  const body = req.body as CouponInput;
  const problem = couponProblems(body);
  if (problem) throw unprocessable(problem, 'INVALID_COUPON');
  const created = await tx(async (db) => {
    if (body.shopId && !(await db.shop.findFirst({ where: { id: body.shopId, deletedAt: null } }))) throw unprocessable('Shop not found', 'INVALID_SHOP');
    if (await db.coupon.findUnique({ where: { code: body.code } })) throw conflict('This coupon code already exists', 'DUPLICATE_CODE');
    const c = await db.coupon.create({ data: { ...body, sourceType: body.shopId ? 'SHOP' : body.sourceType ?? null } });
    await audit({ req, action: 'COUPON_CREATED', entityType: 'Coupon', entityId: c.id, after: body }, db);
    return c;
  });
  ok(res, created, 201);
});

marketingRouter.patch('/coupons/:id', canManage, validate({ params: idParam, body: couponSchema.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<CouponInput>;
  const updated = await tx(async (db) => {
    const c = await db.coupon.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw notFound('Coupon');
    const merged = { ...c, ...body } as unknown as CouponInput;
    const problem = couponProblems(merged);
    if (problem) throw unprocessable(problem, 'INVALID_COUPON');
    if (body.code && body.code !== c.code && (await db.coupon.findUnique({ where: { code: body.code } }))) throw conflict('This coupon code already exists', 'DUPLICATE_CODE');
    const u = await db.coupon.update({ where: { id }, data: body });
    const before = Object.fromEntries(Object.keys(body).map((k) => [k, (c as Record<string, unknown>)[k]]));
    await audit({ req, action: 'COUPON_UPDATED', entityType: 'Coupon', entityId: id, before, after: body }, db);
    return u;
  });
  ok(res, updated);
});

marketingRouter.delete('/coupons/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const c = await db.coupon.findFirst({ where: { id, deletedAt: null } });
    if (!c) throw notFound('Coupon');
    // Free the code for re-use while keeping the row for order history.
    await db.coupon.update({ where: { id }, data: { deletedAt: new Date(), isActive: false, code: `${c.code}~${Date.now().toString(36).toUpperCase()}` } });
    await audit({ req, action: 'COUPON_DELETED', entityType: 'Coupon', entityId: id, before: { code: c.code, isActive: c.isActive }, after: { deleted: true, reason } }, db);
  });
  ok(res, { id, deleted: true });
});

// ── Promotions (home carousel / festival / local specials banners) ──

const PLACEMENTS = ['HOME_CAROUSEL', 'FESTIVAL', 'LOCAL_SPECIAL'] as const;
export const promotionSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    titleKn: z.string().trim().max(80).optional().nullable(),
    subtitle: z.string().trim().max(160).optional().nullable(),
    imageUrl: z.string().max(500).optional().nullable(),
    linkUrl: z
      .string()
      .trim()
      .max(300)
      .regex(/^\/[^\s]*$/, 'Use an in-app path such as /c/fruits')
      .optional()
      .nullable(),
    placement: z.enum(PLACEMENTS).default('HOME_CAROUSEL'),
    sortOrder: z.number().int().min(0).max(1000).default(0),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    isActive: z.boolean().default(true),
  })
  .refine((v) => v.endsAt > v.startsAt, { message: 'The end date must be after the start date', path: ['endsAt'] });

const promoBase = promotionSchema.innerType();

marketingRouter.get('/promotions', canManage, validate({ query: paginationQuery.extend({ placement: z.enum(PLACEMENTS).optional() }) }), async (req, res) => {
  const q = query<z.infer<typeof paginationQuery> & { placement?: (typeof PLACEMENTS)[number] }>(req);
  const where: Prisma.PromotionWhereInput = {};
  if (q.placement) where.placement = q.placement;
  if (q.q) where.title = { contains: q.q, mode: 'insensitive' };
  const [rows, total] = await Promise.all([
    prisma.promotion.findMany({ where, orderBy: [{ placement: 'asc' }, { sortOrder: 'asc' }, { startsAt: 'desc' }], ...pageArgs(q.page, q.pageSize) }),
    prisma.promotion.count({ where }),
  ]);
  const now = new Date();
  paged(
    res,
    rows.map((p) => ({ ...p, state: p.startsAt > now ? 'scheduled' : p.endsAt < now ? 'expired' : 'live', startsAt: p.startsAt.toISOString(), endsAt: p.endsAt.toISOString() })),
    q.page,
    q.pageSize,
    total,
  );
});

marketingRouter.post('/promotions', canManage, validate({ body: promotionSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof promotionSchema>;
  const created = await tx(async (db) => {
    const p = await db.promotion.create({ data: body });
    await audit({ req, action: 'PROMOTION_CREATED', entityType: 'Promotion', entityId: p.id, after: body }, db);
    return p;
  });
  ok(res, created, 201);
});

marketingRouter.patch('/promotions/:id', canManage, validate({ params: idParam, body: promoBase.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof promoBase>>;
  const updated = await tx(async (db) => {
    const p = await db.promotion.findUnique({ where: { id } });
    if (!p) throw notFound('Promotion');
    const startsAt = body.startsAt ?? p.startsAt;
    const endsAt = body.endsAt ?? p.endsAt;
    if (!(endsAt > startsAt)) throw unprocessable('The end date must be after the start date', 'INVALID_DATES');
    const u = await db.promotion.update({ where: { id }, data: body });
    const before = Object.fromEntries(Object.keys(body).map((k) => [k, (p as Record<string, unknown>)[k]]));
    await audit({ req, action: 'PROMOTION_UPDATED', entityType: 'Promotion', entityId: id, before, after: body }, db);
    return u;
  });
  ok(res, updated);
});

/** Promotions are banners with no order history, so they are removed outright (the audit log keeps a copy). */
marketingRouter.delete('/promotions/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const p = await db.promotion.findUnique({ where: { id } });
    if (!p) throw notFound('Promotion');
    await db.promotion.delete({ where: { id } });
    await audit({ req, action: 'PROMOTION_DELETED', entityType: 'Promotion', entityId: id, before: p, after: { reason } }, db);
  });
  ok(res, { id, deleted: true });
});
