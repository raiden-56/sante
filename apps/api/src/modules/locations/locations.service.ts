import { haversineKm, type LatLng, type ServiceabilityDTO } from '@santhe/shared';
import { prisma } from '../../lib/prisma.js';
import { notFound } from '../../lib/errors.js';
import { findZoneForPoint } from './zone.service.js';
import { loadCatalogContext } from '../catalog/catalog.context.js';

/** Public list of served towns with their PIN codes (address entry, "we deliver to…" lists). */
export async function listActiveLocations() {
  const rows = await prisma.location.findMany({
    where: { isActive: true, deletedAt: null },
    orderBy: { name: 'asc' },
    include: { pincodes: { where: { isActive: true }, select: { code: true }, orderBy: { code: 'asc' } } },
  });
  return rows.map((l) => ({
    id: l.id,
    name: l.name,
    nameKn: l.nameKn,
    district: l.district,
    centerLat: l.centerLat,
    centerLng: l.centerLng,
    pincodes: l.pincodes.map((p) => p.code),
  }));
}

/**
 * ServiceabilityDTO plus two computed extras the storefront header needs:
 *  - etaMinutes: fastest live ETA among sources that can deliver here right now (null if none) –
 *    computed with the same ETA model as offers, never a fixed promise;
 *  - sourcesInRange: how many open sources can serve this point.
 */
export type ServiceabilityResult = ServiceabilityDTO & { etaMinutes: number | null; sourcesInRange: number };

/** Is this point inside an active zone, and which SANTHE store is closest? */
export async function serviceability(point: LatLng): Promise<ServiceabilityResult> {
  const [base, ctx] = await Promise.all([zoneServiceability(point), loadCatalogContext(point, null)]);
  const live = [...ctx.sources.values()].filter((s) => s.inRange && s.operational && s.etaMinutes != null);
  return {
    ...base,
    etaMinutes: live.length ? Math.min(...live.map((s) => s.etaMinutes!)) : null,
    sourcesInRange: live.length,
  };
}

async function zoneServiceability(point: LatLng): Promise<ServiceabilityDTO> {
  const [zone, warehouses] = await Promise.all([
    findZoneForPoint(point),
    prisma.warehouse.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, name: true, lat: true, lng: true } }),
  ]);
  let nearest: ServiceabilityDTO['nearestWarehouse'] = null;
  for (const w of warehouses) {
    const d = Math.round(haversineKm(point, w) * 10) / 10;
    if (!nearest || d < nearest.distanceKm) nearest = { id: w.id, name: w.name, distanceKm: d };
  }

  if (!zone) {
    const towns = await prisma.location.findMany({
      where: { isActive: true, deletedAt: null, zones: { some: { isActive: true, deletedAt: null } } },
      select: { name: true },
      orderBy: { name: 'asc' },
    });
    return {
      serviceable: false,
      zone: null,
      nearestWarehouse: nearest,
      message: towns.length
        ? `We don't deliver here yet. SANTHE currently delivers in ${towns.map((t) => t.name).join(', ')}.`
        : `We don't deliver here yet.`,
    };
  }
  return {
    serviceable: true,
    zone: {
      id: zone.id,
      name: zone.name,
      locationName: zone.location.name,
      minOrderPaise: zone.minOrderPaise,
      freeDeliveryAbovePaise: zone.freeDeliveryAbovePaise,
      baseEtaMinutes: zone.baseEtaMinutes,
    },
    nearestWarehouse: nearest,
    message: `Delivering in ${zone.location.name}${nearest ? ` · nearest SANTHE store ${nearest.distanceKm} km away` : ''}`,
  };
}

/** PIN code fallback for address entry without GPS. */
export async function pincodeLookup(code: string) {
  const pin = await prisma.pincode.findFirst({
    where: { code, isActive: true, location: { isActive: true, deletedAt: null } },
    include: { location: true },
  });
  if (!pin) throw notFound('PIN code');
  const l = pin.location;
  const zone = await findZoneForPoint({ lat: l.centerLat, lng: l.centerLng });
  return {
    location: { id: l.id, name: l.name, nameKn: l.nameKn, district: l.district, state: l.state },
    centerLat: l.centerLat,
    centerLng: l.centerLng,
    serviceable: !!zone,
  };
}
