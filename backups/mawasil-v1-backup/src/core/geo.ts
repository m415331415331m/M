export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function calculateDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h = sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLng * sinLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(EARTH_RADIUS_KM * c * 100) / 100;
}

export function isWithinDeliveryZone(branchPoint: GeoPoint, customerPoint: GeoPoint, radiusKm: number): boolean {
  if (radiusKm <= 0) return false;
  return calculateDistanceKm(branchPoint, customerPoint) <= radiusKm;
}

export function estimateDeliveryMinutes(distanceKm: number, prepTimeMins: number): number {
  const travelMins = Math.max(6, Math.round((distanceKm / 30) * 60));
  return Math.max(10, prepTimeMins + travelMins);
}

export function interpolateRoutePoint(start: GeoPoint, end: GeoPoint, progress: number): GeoPoint {
  const clamped = Math.min(1, Math.max(0, progress));
  return {
    lat: Math.round((start.lat + (end.lat - start.lat) * clamped) * 100000) / 100000,
    lng: Math.round((start.lng + (end.lng - start.lng) * clamped) * 100000) / 100000,
  };
}
