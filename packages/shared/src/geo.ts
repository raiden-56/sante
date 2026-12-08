export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in kilometres. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Road distance is longer than straight-line distance; 1.3 is a common urban detour factor. */
export const ROAD_FACTOR = 1.3;

export interface EtaInput {
  distanceKm: number;
  prepMinutes: number;
  /** Orders currently queued at the source (placed/accepted/preparing). */
  queueLength: number;
  /** How many orders the source can prepare per hour. */
  capacityPerHour: number;
  /** Online riders available near the source. */
  availableRiders: number;
  avgSpeedKmph?: number;
}

/**
 * Delivery estimate from distance, preparation time and current load.
 * We never promise a fixed "10 minutes": the queue delay grows with load
 * and a rider shortage adds a wait buffer.
 */
export function estimateEtaMinutes(input: EtaInput): number {
  const speed = input.avgSpeedKmph ?? 18;
  const travel = ((input.distanceKm * ROAD_FACTOR) / speed) * 60;
  const capacity = Math.max(1, input.capacityPerHour);
  const queueDelay = (input.queueLength / capacity) * 60;
  const riderWait = input.availableRiders > 0 ? 2 : 12;
  return Math.max(10, Math.ceil(input.prepMinutes + queueDelay + travel + riderWait));
}
