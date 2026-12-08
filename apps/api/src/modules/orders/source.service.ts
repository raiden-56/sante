import type { FulfilmentSourceType } from '@prisma/client';
import { estimateEtaMinutes, haversineKm, type LatLng } from '@santhe/shared';
import { prisma, type Db } from '../../lib/prisma.js';
import { notFound } from '../../lib/errors.js';
import { isWithinHours } from '../locations/zone.service.js';

/** A fulfilment location (shop or warehouse) normalised to one shape. */
export interface FulfilmentSource {
  sourceType: FulfilmentSourceType;
  id: string;
  shopId: string | null;
  warehouseId: string | null;
  name: string;
  phone: string | null;
  addressLine: string;
  lat: number;
  lng: number;
  zoneId: string | null;
  serviceRadiusKm: number;
  prepMinutes: number;
  capacityPerHour: number;
  /** Shop-level override; null = use each category's rate. Warehouses never pay commission. */
  commissionBps: number | null;
  operational: boolean;
  closedReason: string | null;
}

export async function getSource(sourceType: FulfilmentSourceType, id: string, db: Db = prisma): Promise<FulfilmentSource> {
  if (sourceType === 'SHOP') {
    const shop = await db.shop.findFirst({ where: { id, deletedAt: null } });
    if (!shop) throw notFound('Shop');
    const inHours = isWithinHours(shop.openingTime, shop.closingTime);
    const operational = shop.status === 'APPROVED' && shop.isOpen && inHours;
    return {
      sourceType,
      id,
      shopId: id,
      warehouseId: null,
      name: shop.name,
      phone: shop.phone,
      addressLine: shop.addressLine,
      lat: shop.lat,
      lng: shop.lng,
      zoneId: shop.zoneId,
      serviceRadiusKm: shop.serviceRadiusKm,
      prepMinutes: shop.avgPrepMinutes,
      capacityPerHour: 12,
      commissionBps: shop.commissionBps,
      operational,
      closedReason:
        shop.status !== 'APPROVED'
          ? 'This shop is not accepting orders'
          : !shop.isOpen
            ? `${shop.name} is closed right now`
            : !inHours
              ? `${shop.name} opens at ${shop.openingTime}`
              : null,
    };
  }
  const wh = await db.warehouse.findFirst({ where: { id, deletedAt: null } });
  if (!wh) throw notFound('Warehouse');
  const inHours = isWithinHours(wh.openingTime, wh.closingTime);
  return {
    sourceType,
    id,
    shopId: null,
    warehouseId: id,
    name: wh.name,
    phone: null,
    addressLine: wh.addressLine,
    lat: wh.lat,
    lng: wh.lng,
    zoneId: wh.zoneId,
    serviceRadiusKm: wh.serviceRadiusKm,
    prepMinutes: wh.avgPickMinutes,
    capacityPerHour: wh.maxOrdersPerHour,
    commissionBps: 0,
    operational: wh.isActive && inHours,
    closedReason: !wh.isActive ? 'Warehouse unavailable' : !inHours ? `Opens at ${wh.openingTime}` : null,
  };
}

export function distanceTo(source: Pick<FulfilmentSource, 'lat' | 'lng'>, point: LatLng) {
  return Math.round(haversineKm({ lat: source.lat, lng: source.lng }, point) * 100) / 100;
}

/** ETA from live load: active orders queued at the source and online riders nearby. */
export async function estimateEta(source: FulfilmentSource, distanceKm: number, db: Db = prisma): Promise<number> {
  const [queueLength, availableRiders] = await Promise.all([
    db.order.count({
      where: {
        ...(source.sourceType === 'SHOP' ? { shopId: source.id } : { warehouseId: source.id }),
        status: { in: ['PLACED', 'ACCEPTED', 'PREPARING'] },
      },
    }),
    db.deliveryPartner.count({
      where: {
        status: 'APPROVED',
        isOnline: true,
        deletedAt: null,
        assignments: { none: { status: { in: ['ACCEPTED', 'PICKED_UP'] } } },
      },
    }),
  ]);
  return estimateEtaMinutes({
    distanceKm,
    prepMinutes: source.prepMinutes,
    queueLength,
    capacityPerHour: source.capacityPerHour,
    availableRiders,
  });
}
