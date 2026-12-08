import { estimateEtaMinutes, haversineKm, type FulfilmentSourceType, type LatLng } from '@santhe/shared';
import { prisma } from '../../lib/prisma.js';
import { getSetting } from '../../lib/settings.js';
import { findZoneForPoint, isWithinHours, type ZoneWithLocation } from '../locations/zone.service.js';
import { isWithinRange, type AllocationStrategy, type SourceSnapshot } from './offer.ranking.js';

/**
 * Everything the catalogue needs to know about fulfilment sources for ONE request:
 * which sources can serve the customer's point, how far they are and how long delivery takes.
 *
 * Built with a fixed number of queries regardless of catalogue size:
 *   warehouses + approved shops (2), zone lookup (1), queue counts grouped per source (2), online riders (1).
 * ETA uses the same shared `estimateEtaMinutes` formula and inputs as orders/source.service.ts → estimateEta,
 * but with the queue counts batched instead of two queries per source (no N+1 on listing pages).
 */
export interface SourceInfo extends SourceSnapshot {
  lat: number;
  lng: number;
  serviceRadiusKm: number;
  prepMinutes: number;
  capacityPerHour: number;
}

export interface CatalogContext {
  point: LatLng | null;
  zone: ZoneWithLocation | null;
  strategy: AllocationStrategy;
  maxDistanceKm: number;
  /** keyed by `${sourceType}:${id}` */
  sources: Map<string, SourceInfo>;
  userId: string | null;
}

export const sourceKey = (t: FulfilmentSourceType, id: string) => `${t}:${id}`;

const roundKm = (km: number) => Math.round(km * 100) / 100;
const QUEUED = ['PLACED', 'ACCEPTED', 'PREPARING'] as const;

export function pointFrom(q: { lat?: number; lng?: number }): LatLng | null {
  if (q.lat == null || q.lng == null || !Number.isFinite(q.lat) || !Number.isFinite(q.lng)) return null;
  if (Math.abs(q.lat) > 90 || Math.abs(q.lng) > 180) return null;
  return { lat: q.lat, lng: q.lng };
}

/**
 * @param scopeShopId when set and no point is given, that shop is treated as "in range" with unknown
 *                    distance/ETA so its own listing prices can be shown on the shop page.
 */
export async function loadCatalogContext(
  point: LatLng | null,
  userId: string | null,
  opts: { scopeShopId?: string } = {},
): Promise<CatalogContext> {
  const [rules, warehouses, shops, zone] = await Promise.all([
    getSetting('allocation.rules'),
    prisma.warehouse.findMany({
      where: { deletedAt: null, isActive: true },
      select: { id: true, name: true, lat: true, lng: true, serviceRadiusKm: true, openingTime: true, closingTime: true, avgPickMinutes: true, maxOrdersPerHour: true, isActive: true },
    }),
    prisma.shop.findMany({
      where: { deletedAt: null, status: 'APPROVED' },
      select: { id: true, name: true, lat: true, lng: true, serviceRadiusKm: true, openingTime: true, closingTime: true, avgPrepMinutes: true, isOpen: true },
    }),
    point ? findZoneForPoint(point) : Promise.resolve(null),
  ]);

  const sources = new Map<string, SourceInfo>();
  // A point outside every active zone cannot be served by anyone (checkout would refuse it).
  const serviceable = !!point && !!zone;

  for (const w of warehouses) {
    const distanceKm = point ? roundKm(haversineKm(point, w)) : null;
    sources.set(sourceKey('WAREHOUSE', w.id), {
      sourceType: 'WAREHOUSE',
      id: w.id,
      name: w.name,
      lat: w.lat,
      lng: w.lng,
      serviceRadiusKm: w.serviceRadiusKm,
      prepMinutes: w.avgPickMinutes,
      capacityPerHour: w.maxOrdersPerHour,
      distanceKm,
      etaMinutes: null,
      inRange: serviceable && distanceKm != null && isWithinRange(distanceKm, w.serviceRadiusKm, rules.maxDistanceKm),
      operational: w.isActive && isWithinHours(w.openingTime, w.closingTime),
    });
  }
  for (const s of shops) {
    const distanceKm = point ? roundKm(haversineKm(point, s)) : null;
    const scoped = !point && opts.scopeShopId === s.id;
    sources.set(sourceKey('SHOP', s.id), {
      sourceType: 'SHOP',
      id: s.id,
      name: s.name,
      lat: s.lat,
      lng: s.lng,
      serviceRadiusKm: s.serviceRadiusKm,
      prepMinutes: s.avgPrepMinutes,
      capacityPerHour: 12, // same assumption as source.service.ts
      distanceKm,
      etaMinutes: null,
      inRange: scoped || (serviceable && distanceKm != null && isWithinRange(distanceKm, s.serviceRadiusKm, rules.maxDistanceKm)),
      operational: s.isOpen && isWithinHours(s.openingTime, s.closingTime),
    });
  }

  if (point) await attachEtas([...sources.values()].filter((s) => s.inRange && s.distanceKm != null));

  return { point, zone, strategy: rules.strategy, maxDistanceKm: rules.maxDistanceKm, sources, userId };
}

async function attachEtas(inRange: SourceInfo[]) {
  if (inRange.length === 0) return;
  const shopIds = inRange.filter((s) => s.sourceType === 'SHOP').map((s) => s.id);
  const whIds = inRange.filter((s) => s.sourceType === 'WAREHOUSE').map((s) => s.id);
  const [shopQueues, whQueues, availableRiders] = await Promise.all([
    shopIds.length
      ? prisma.order.groupBy({ by: ['shopId'], where: { shopId: { in: shopIds }, status: { in: [...QUEUED] } }, _count: { _all: true } })
      : Promise.resolve([]),
    whIds.length
      ? prisma.order.groupBy({ by: ['warehouseId'], where: { warehouseId: { in: whIds }, status: { in: [...QUEUED] } }, _count: { _all: true } })
      : Promise.resolve([]),
    prisma.deliveryPartner.count({
      where: { status: 'APPROVED', isOnline: true, deletedAt: null, assignments: { none: { status: { in: ['ACCEPTED', 'PICKED_UP'] } } } },
    }),
  ]);
  const queue = new Map<string, number>();
  for (const r of shopQueues) if (r.shopId) queue.set(sourceKey('SHOP', r.shopId), r._count._all);
  for (const r of whQueues) if (r.warehouseId) queue.set(sourceKey('WAREHOUSE', r.warehouseId), r._count._all);
  for (const s of inRange) {
    s.etaMinutes = estimateEtaMinutes({
      distanceKm: s.distanceKm!,
      prepMinutes: s.prepMinutes,
      queueLength: queue.get(sourceKey(s.sourceType, s.id)) ?? 0,
      capacityPerHour: s.capacityPerHour,
      availableRiders,
    });
  }
}

export function inRangeIds(ctx: CatalogContext, type: FulfilmentSourceType): string[] {
  return [...ctx.sources.values()].filter((s) => s.sourceType === type && s.inRange).map((s) => s.id);
}
