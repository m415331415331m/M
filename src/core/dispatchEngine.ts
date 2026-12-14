import { calculateDistanceKm, isWithinDeliveryZone, type GeoPoint } from './geo';

export interface CandidateDriver {
  id: number;
  isOnline: boolean;
  verificationStatus: string;
  zoneId: number | null;
  currentLat: number | null;
  currentLng: number | null;
  activeOrderCount: number;
}

export interface DispatchStoreTarget {
  id: number;
  zoneId: number | null;
  location: GeoPoint;
  deliveryRadiusKm: number;
}

export interface DispatchOfferCandidate {
  driverId: number;
  distanceKm: number;
  expiresAt: Date;
}

export function selectBestDriverForOrder(
  store: DispatchStoreTarget,
  drivers: CandidateDriver[],
  excludedDriverIds: number[],
  offerTimeoutSeconds = 90,
  now = new Date(),
): DispatchOfferCandidate | null {
  const excluded = new Set(excludedDriverIds);

  const eligible = drivers
    .filter((d) => {
      if (excluded.has(d.id)) return false;
      if (!d.isOnline) return false;
      if (d.verificationStatus !== 'APPROVED') return false;
      if (d.activeOrderCount >= 2) return false;
      if (store.zoneId && d.zoneId && d.zoneId !== store.zoneId) return false;
      if (d.currentLat == null || d.currentLng == null) return false;
      return isWithinDeliveryZone(store.location, { lat: d.currentLat, lng: d.currentLng }, store.deliveryRadiusKm);
    })
    .map((d) => ({
      driverId: d.id,
      distanceKm: calculateDistanceKm(store.location, { lat: d.currentLat!, lng: d.currentLng! }),
      activeOrderCount: d.activeOrderCount,
    }))
    .sort((a, b) => a.activeOrderCount - b.activeOrderCount || a.distanceKm - b.distanceKm);

  const best = eligible[0];
  if (!best) return null;

  return {
    driverId: best.driverId,
    distanceKm: best.distanceKm,
    expiresAt: new Date(now.getTime() + offerTimeoutSeconds * 1000),
  };
}
