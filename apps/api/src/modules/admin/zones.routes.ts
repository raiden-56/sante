import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { ACTIVE_ORDER_STATUSES, PERMISSIONS, locationSchema, zoneSchema } from '@santhe/shared';
import { requirePermission } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ok, query } from '../../lib/http.js';
import { prisma, tx, type Tx } from '../../lib/prisma.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { audit } from '../../lib/audit.js';
import { activeBody, boolQuery, idParam, param, reasonBody } from './admin.common.js';

export const zonesRouter = Router();
const canManage = requirePermission(PERMISSIONS.ZONE_MANAGE);

// ── Locations (towns) with PIN codes ──

const locationInclude = {
  pincodes: { where: { isActive: true }, orderBy: { code: 'asc' as const } },
  _count: { select: { zones: { where: { deletedAt: null } } } },
} satisfies Prisma.LocationInclude;

function locationRow(l: Prisma.LocationGetPayload<{ include: typeof locationInclude }>) {
  return {
    id: l.id,
    name: l.name,
    nameKn: l.nameKn,
    district: l.district,
    state: l.state,
    isActive: l.isActive,
    centerLat: l.centerLat,
    centerLng: l.centerLng,
    pincodes: l.pincodes.map((p) => p.code),
    zoneCount: l._count.zones,
    updatedAt: l.updatedAt.toISOString(),
  };
}

zonesRouter.get('/locations', canManage, validate({ query: z.object({ active: boolQuery, q: z.string().max(60).optional() }) }), async (req, res) => {
  const q = query<{ active?: boolean; q?: string }>(req);
  const where: Prisma.LocationWhereInput = { deletedAt: null };
  if (q.active !== undefined) where.isActive = q.active;
  if (q.q) where.OR = [{ name: { contains: q.q, mode: 'insensitive' } }, { pincodes: { some: { code: { startsWith: q.q } } } }];
  const rows = await prisma.location.findMany({ where, orderBy: { name: 'asc' }, include: locationInclude });
  ok(res, rows.map(locationRow));
});

/** Makes `codes` the active PIN codes of `locationId`. A code owned (actively) by another location is refused. */
async function syncPincodes(db: Tx, locationId: string, codes: string[]) {
  const unique = [...new Set(codes)];
  const taken = await db.pincode.findMany({ where: { code: { in: unique }, locationId: { not: locationId }, isActive: true }, include: { location: { select: { name: true, deletedAt: true } } } });
  const clash = taken.filter((t) => !t.location.deletedAt);
  if (clash.length) throw conflict(`PIN code already belongs to another town: ${clash.map((c) => `${c.code} (${c.location.name})`).join(', ')}`, 'PINCODE_TAKEN');
  for (const code of unique) {
    await db.pincode.upsert({ where: { code }, update: { locationId, isActive: true }, create: { code, locationId } });
  }
  await db.pincode.updateMany({ where: { locationId, code: { notIn: unique } }, data: { isActive: false } });
}

zonesRouter.post('/locations', canManage, validate({ body: locationSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof locationSchema>;
  const created = await tx(async (db) => {
    const dup = await db.location.findFirst({ where: { name: body.name, district: body.district } });
    if (dup && !dup.deletedAt) throw conflict('This town already exists in the district', 'DUPLICATE_LOCATION');
    const { pincodes, ...data } = body;
    // A previously deleted town with the same name is restored instead of violating the unique key.
    const l = dup ? await db.location.update({ where: { id: dup.id }, data: { ...data, deletedAt: null } }) : await db.location.create({ data });
    await syncPincodes(db, l.id, pincodes);
    await audit({ req, action: 'LOCATION_CREATED', entityType: 'Location', entityId: l.id, after: body }, db);
    return db.location.findUniqueOrThrow({ where: { id: l.id }, include: locationInclude });
  });
  ok(res, locationRow(created), 201);
});

zonesRouter.patch('/locations/:id', canManage, validate({ params: idParam, body: locationSchema.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof locationSchema>>;
  const updated = await tx(async (db) => {
    const l = await db.location.findFirst({ where: { id, deletedAt: null }, include: locationInclude });
    if (!l) throw notFound('Location');
    const { pincodes, ...data } = body;
    if (Object.keys(data).length) await db.location.update({ where: { id }, data });
    if (pincodes) await syncPincodes(db, id, pincodes);
    const before = { ...Object.fromEntries(Object.keys(data).map((k) => [k, (l as Record<string, unknown>)[k]])), ...(pincodes ? { pincodes: l.pincodes.map((p) => p.code) } : {}) };
    await audit({ req, action: 'LOCATION_UPDATED', entityType: 'Location', entityId: id, before, after: body }, db);
    return db.location.findUniqueOrThrow({ where: { id }, include: locationInclude });
  });
  ok(res, locationRow(updated));
});

zonesRouter.patch('/locations/:id/active', canManage, validate({ params: idParam, body: activeBody }), async (req, res) => {
  const id = param(req, 'id');
  const { isActive, reason } = req.body as z.infer<typeof activeBody>;
  const updated = await tx(async (db) => {
    const l = await db.location.findFirst({ where: { id, deletedAt: null } });
    if (!l) throw notFound('Location');
    if (!isActive && (!reason || reason.length < 5)) throw unprocessable('Give a reason for pausing this town', 'REASON_REQUIRED');
    const u = await db.location.update({ where: { id }, data: { isActive }, include: locationInclude });
    await audit({ req, action: isActive ? 'LOCATION_ACTIVATED' : 'LOCATION_DEACTIVATED', entityType: 'Location', entityId: id, before: { isActive: l.isActive }, after: { isActive, reason: reason ?? null } }, db);
    return u;
  });
  ok(res, locationRow(updated));
});

async function activeOrdersInZones(db: Tx, zoneIds: string[]) {
  if (!zoneIds.length) return 0;
  return db.order.count({ where: { zoneId: { in: zoneIds }, status: { in: ACTIVE_ORDER_STATUSES } } });
}

zonesRouter.delete('/locations/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const l = await db.location.findFirst({ where: { id, deletedAt: null }, include: { zones: { where: { deletedAt: null }, select: { id: true } } } });
    if (!l) throw notFound('Location');
    const active = await activeOrdersInZones(db, l.zones.map((z) => z.id));
    if (active) throw conflict(`${active} orders in this town are still in progress`, 'HAS_ACTIVE_ORDERS', { activeOrders: active });
    const now = new Date();
    await db.serviceZone.updateMany({ where: { locationId: id, deletedAt: null }, data: { deletedAt: now, isActive: false } });
    await db.pincode.updateMany({ where: { locationId: id }, data: { isActive: false } });
    await db.location.update({ where: { id }, data: { deletedAt: now, isActive: false } });
    await audit({ req, action: 'LOCATION_DELETED', entityType: 'Location', entityId: id, before: { name: l.name, zones: l.zones.length }, after: { deleted: true, reason } }, db);
  });
  ok(res, { id, deleted: true });
});

// ── Service zones ──

zonesRouter.get('/zones', canManage, validate({ query: z.object({ locationId: z.string().uuid().optional(), active: boolQuery }) }), async (req, res) => {
  const q = query<{ locationId?: string; active?: boolean }>(req);
  const where: Prisma.ServiceZoneWhereInput = { deletedAt: null, location: { deletedAt: null } };
  if (q.locationId) where.locationId = q.locationId;
  if (q.active !== undefined) where.isActive = q.active;
  const rows = await prisma.serviceZone.findMany({
    where,
    orderBy: [{ location: { name: 'asc' } }, { name: 'asc' }],
    include: {
      location: { select: { id: true, name: true } },
      _count: { select: { warehouses: { where: { deletedAt: null } }, shops: { where: { deletedAt: null, status: 'APPROVED' } }, deliveryPartners: { where: { status: 'APPROVED' } } } },
    },
  });
  const active = await prisma.order.groupBy({ by: ['zoneId'], where: { zoneId: { in: rows.map((r) => r.id) }, status: { in: ACTIVE_ORDER_STATUSES } }, _count: true });
  const activeMap = new Map(active.map((a) => [a.zoneId, a._count]));
  ok(
    res,
    rows.map((z) => ({
      id: z.id,
      locationId: z.locationId,
      locationName: z.location.name,
      name: z.name,
      centerLat: z.centerLat,
      centerLng: z.centerLng,
      radiusKm: z.radiusKm,
      isActive: z.isActive,
      baseDeliveryFeePaise: z.baseDeliveryFeePaise,
      perKmFeePaise: z.perKmFeePaise,
      freeDeliveryAbovePaise: z.freeDeliveryAbovePaise,
      minOrderPaise: z.minOrderPaise,
      handlingFeePaise: z.handlingFeePaise,
      baseEtaMinutes: z.baseEtaMinutes,
      warehouses: z._count.warehouses,
      shops: z._count.shops,
      riders: z._count.deliveryPartners,
      activeOrders: activeMap.get(z.id) ?? 0,
      updatedAt: z.updatedAt.toISOString(),
    })),
  );
});

async function assertLocation(db: Tx, locationId: string) {
  const l = await db.location.findFirst({ where: { id: locationId, deletedAt: null } });
  if (!l) throw unprocessable('Choose an existing town', 'INVALID_LOCATION');
}

zonesRouter.post('/zones', canManage, validate({ body: zoneSchema }), async (req, res) => {
  const body = req.body as z.infer<typeof zoneSchema>;
  const created = await tx(async (db) => {
    await assertLocation(db, body.locationId);
    const zn = await db.serviceZone.create({ data: body });
    await audit({ req, action: 'ZONE_CREATED', entityType: 'ServiceZone', entityId: zn.id, after: body }, db);
    return zn;
  });
  ok(res, created, 201);
});

zonesRouter.patch('/zones/:id', canManage, validate({ params: idParam, body: zoneSchema.partial() }), async (req, res) => {
  const id = param(req, 'id');
  const body = req.body as Partial<z.infer<typeof zoneSchema>>;
  const updated = await tx(async (db) => {
    const zn = await db.serviceZone.findFirst({ where: { id, deletedAt: null } });
    if (!zn) throw notFound('Zone');
    if (body.locationId) await assertLocation(db, body.locationId);
    const u = await db.serviceZone.update({ where: { id }, data: body });
    const before = Object.fromEntries(Object.keys(body).map((k) => [k, (zn as Record<string, unknown>)[k]]));
    await audit({ req, action: 'ZONE_UPDATED', entityType: 'ServiceZone', entityId: id, before, after: body }, db);
    return u;
  });
  ok(res, updated);
});

zonesRouter.patch('/zones/:id/active', canManage, validate({ params: idParam, body: activeBody }), async (req, res) => {
  const id = param(req, 'id');
  const { isActive, reason } = req.body as z.infer<typeof activeBody>;
  const updated = await tx(async (db) => {
    const zn = await db.serviceZone.findFirst({ where: { id, deletedAt: null } });
    if (!zn) throw notFound('Zone');
    if (!isActive && (!reason || reason.length < 5)) throw unprocessable('Give a reason for pausing this zone', 'REASON_REQUIRED');
    const u = await db.serviceZone.update({ where: { id }, data: { isActive } });
    await audit({ req, action: isActive ? 'ZONE_ACTIVATED' : 'ZONE_DEACTIVATED', entityType: 'ServiceZone', entityId: id, before: { isActive: zn.isActive }, after: { isActive, reason: reason ?? null } }, db);
    return u;
  });
  ok(res, updated);
});

/** Soft delete. Refused while the zone has orders in progress. */
zonesRouter.delete('/zones/:id', canManage, validate({ params: idParam, body: reasonBody }), async (req, res) => {
  const id = param(req, 'id');
  const { reason } = req.body as z.infer<typeof reasonBody>;
  await tx(async (db) => {
    const zn = await db.serviceZone.findFirst({ where: { id, deletedAt: null } });
    if (!zn) throw notFound('Zone');
    const active = await activeOrdersInZones(db, [id]);
    if (active) throw conflict(`${active} orders in this zone are still in progress`, 'HAS_ACTIVE_ORDERS', { activeOrders: active });
    await db.serviceZone.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    await db.warehouse.updateMany({ where: { zoneId: id }, data: { zoneId: null } });
    await db.shop.updateMany({ where: { zoneId: id }, data: { zoneId: null } });
    await db.deliveryPartner.updateMany({ where: { homeZoneId: id }, data: { homeZoneId: null } });
    await audit({ req, action: 'ZONE_DELETED', entityType: 'ServiceZone', entityId: id, before: { name: zn.name, isActive: zn.isActive }, after: { deleted: true, reason } }, db);
  });
  ok(res, { id, deleted: true });
});
