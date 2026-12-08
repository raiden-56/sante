import { haversineKm, type LatLng } from '@santhe/shared';
import type { ServiceZone, Location } from '@prisma/client';
import { prisma, type Db } from '../../lib/prisma.js';

export type ZoneWithLocation = ServiceZone & { location: Location };

/** The active zone whose circle contains the point (closest centre wins on overlap). */
export async function findZoneForPoint(point: LatLng, db: Db = prisma): Promise<ZoneWithLocation | null> {
  const zones = await db.serviceZone.findMany({
    where: { isActive: true, deletedAt: null, location: { isActive: true, deletedAt: null } },
    include: { location: true },
  });
  let best: { zone: ZoneWithLocation; d: number } | null = null;
  for (const zone of zones) {
    const d = haversineKm(point, { lat: zone.centerLat, lng: zone.centerLng });
    if (d <= zone.radiusKm && (!best || d < best.d)) best = { zone, d };
  }
  return best?.zone ?? null;
}

/** "HH:MM" strings compared in India Standard Time. */
export function isWithinHours(opening: string, closing: string, now = new Date()): boolean {
  const ist = new Date(now.getTime() + (330 + now.getTimezoneOffset()) * 60_000);
  const minutes = ist.getHours() * 60 + ist.getMinutes();
  const [oh, om] = opening.split(':').map(Number) as [number, number];
  const [ch, cm] = closing.split(':').map(Number) as [number, number];
  const open = oh * 60 + om;
  const close = ch * 60 + cm;
  return open <= close ? minutes >= open && minutes < close : minutes >= open || minutes < close;
}
