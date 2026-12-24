import { calculateDistanceKm, isWithinDeliveryZone, type GeoPoint } from './geo';

export interface CandidateDriver {
  id: number;
  isOnline: boolean;
  verificationStatus: string;
  zoneId: number | null;
  currentLat: number | null;
  currentLng: number | null;
  lastLocationAt?: Date | string | null;
  vehicleType?: string | null;
  activeOrderCount: number;
  ratingAvg?: number | string | null;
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
  etaMinutes: number;
  locationAgeMinutes: number | null;
  expiresAt: Date;
}

export type DispatchExclusionReason =
  | 'PREVIOUSLY_DECLINED_OR_EXPIRED'
  | 'OFFLINE'
  | 'NOT_VERIFIED'
  | 'MAX_ACTIVE_TASKS'
  | 'WRONG_ZONE'
  | 'MISSING_GPS'
  | 'NO_RECENT_GPS'
  | 'STALE_GPS'
  | 'OUT_OF_RADIUS';

export interface EvaluatedDriverCandidate {
  driverId: number;
  eligible: boolean;
  reasonCode: DispatchExclusionReason | null;
  distanceKm: number | null;
  etaMinutes: number | null;
  locationAgeMinutes: number | null;
  activeOrderCount: number;
}

export interface DispatchEvaluationResult {
  best: DispatchOfferCandidate | null;
  eligible: EvaluatedDriverCandidate[];
  excluded: EvaluatedDriverCandidate[];
}

export interface DispatchSelectionOptions {
  offerTimeoutSeconds?: number;
  maxLocationAgeMinutes?: number;
  maxActiveOrders?: number;
  requireLocationTimestamp?: boolean;
  now?: Date;
}

export function estimatePickupEtaMinutes(distanceKm: number, vehicleType?: string | null): number {
  const normalized = (vehicleType || 'MOTORCYCLE').toUpperCase();
  const speedKmh = normalized === 'BICYCLE' ? 15 : normalized === 'CAR' ? 26 : 34;
  const prepBufferMins = normalized === 'CAR' ? 4 : 2;
  const travelMins = (Math.max(0, distanceKm) / speedKmh) * 60 + prepBufferMins;
  return Math.max(2, Math.round(travelMins));
}

export function computeLocationAgeMinutes(
  lastLocationAt: Date | string | null | undefined,
  now = new Date(),
): number | null {
  if (!lastLocationAt) return null;
  const ts = lastLocationAt instanceof Date ? lastLocationAt.getTime() : new Date(lastLocationAt).getTime();
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.round(((now.getTime() - ts) / 60000) * 10) / 10);
}

export function evaluateDispatchCandidates(
  store: DispatchStoreTarget,
  drivers: CandidateDriver[],
  excludedDriverIds: number[],
  options: DispatchSelectionOptions = {},
): DispatchEvaluationResult {
  const now = options.now ?? new Date();
  const offerTimeoutSeconds = options.offerTimeoutSeconds ?? 90;
  const maxLocationAgeMinutes = options.maxLocationAgeMinutes ?? 15;
  const maxActiveOrders = options.maxActiveOrders ?? 2;
  const requireLocationTimestamp = options.requireLocationTimestamp ?? false;
  const excludedSet = new Set(excludedDriverIds);

  const eligible: EvaluatedDriverCandidate[] = [];
  const excluded: EvaluatedDriverCandidate[] = [];

  for (const d of drivers) {
    const locationAgeMinutes = computeLocationAgeMinutes(d.lastLocationAt, now);
    const hasCoords =
      d.currentLat != null &&
      d.currentLng != null &&
      Number.isFinite(d.currentLat) &&
      Number.isFinite(d.currentLng);
    const distanceKm = hasCoords
      ? calculateDistanceKm(store.location, { lat: d.currentLat!, lng: d.currentLng! })
      : null;
    const etaMinutes =
      distanceKm != null ? estimatePickupEtaMinutes(distanceKm, d.vehicleType) : null;

    let reasonCode: DispatchExclusionReason | null = null;

    if (excludedSet.has(d.id)) {
      reasonCode = 'PREVIOUSLY_DECLINED_OR_EXPIRED';
    } else if (d.verificationStatus !== 'APPROVED') {
      reasonCode = 'NOT_VERIFIED';
    } else if (!d.isOnline) {
      reasonCode = 'OFFLINE';
    } else if (d.activeOrderCount >= maxActiveOrders) {
      reasonCode = 'MAX_ACTIVE_TASKS';
    } else if (store.zoneId && d.zoneId && d.zoneId !== store.zoneId) {
      reasonCode = 'WRONG_ZONE';
    } else if (!hasCoords) {
      reasonCode = 'MISSING_GPS';
    } else if (requireLocationTimestamp && locationAgeMinutes === null) {
      reasonCode = 'NO_RECENT_GPS';
    } else if (locationAgeMinutes !== null && locationAgeMinutes > maxLocationAgeMinutes) {
      reasonCode = 'STALE_GPS';
    } else if (
      !isWithinDeliveryZone(
        store.location,
        { lat: d.currentLat!, lng: d.currentLng! },
        store.deliveryRadiusKm,
      )
    ) {
      reasonCode = 'OUT_OF_RADIUS';
    }

    const row: EvaluatedDriverCandidate = {
      driverId: d.id,
      eligible: reasonCode === null,
      reasonCode,
      distanceKm,
      etaMinutes,
      locationAgeMinutes,
      activeOrderCount: d.activeOrderCount,
    };

    if (row.eligible) {
      eligible.push(row);
    } else {
      excluded.push(row);
    }
  }

  eligible.sort(
    (a, b) =>
      a.activeOrderCount - b.activeOrderCount ||
      (a.etaMinutes ?? Number.MAX_SAFE_INTEGER) - (b.etaMinutes ?? Number.MAX_SAFE_INTEGER) ||
      (a.distanceKm ?? Number.MAX_SAFE_INTEGER) - (b.distanceKm ?? Number.MAX_SAFE_INTEGER) ||
      a.driverId - b.driverId,
  );

  const top = eligible[0];
  const best: DispatchOfferCandidate | null =
    top && top.distanceKm !== null && top.etaMinutes !== null
      ? {
          driverId: top.driverId,
          distanceKm: top.distanceKm,
          etaMinutes: top.etaMinutes,
          locationAgeMinutes: top.locationAgeMinutes,
          expiresAt: new Date(now.getTime() + offerTimeoutSeconds * 1000),
        }
      : null;

  return { best, eligible, excluded };
}

export function selectBestDriverForOrder(
  store: DispatchStoreTarget,
  drivers: CandidateDriver[],
  excludedDriverIds: number[],
  offerTimeoutSeconds = 90,
  now = new Date(),
): DispatchOfferCandidate | null {
  const { best } = evaluateDispatchCandidates(store, drivers, excludedDriverIds, {
    offerTimeoutSeconds,
    now,
    requireLocationTimestamp: false,
  });
  return best;
}

export interface SlowOfferEvaluation {
  shouldWarn: boolean;
  elapsedSec: number;
  remainingSec: number;
  totalSec: number;
}

/**
 * Triggers a proactive slow-acceptance warning once an active driver offer
 * crosses 50% of its response window (or 30s elapsed, whichever comes first),
 * while still leaving >2 seconds before automatic expiry and cascade.
 */
export function shouldWarnSlowDriverOffer(
  createdAt: Date | string,
  expiresAt: Date | string,
  now = new Date(),
): SlowOfferEvaluation {
  const createdMs = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime();
  const expiresMs = expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  const nowMs = now.getTime();
  if (!Number.isFinite(createdMs) || !Number.isFinite(expiresMs) || expiresMs <= createdMs) {
    return { shouldWarn: false, elapsedSec: 0, remainingSec: 0, totalSec: 0 };
  }
  const totalSec = Math.max(1, Math.round((expiresMs - createdMs) / 1000));
  const elapsedSec = Math.max(0, Math.round((nowMs - createdMs) / 1000));
  const remainingSec = Math.max(0, Math.round((expiresMs - nowMs) / 1000));
  const thresholdSec = Math.min(30, Math.max(10, Math.round(totalSec * 0.5)));
  const shouldWarn = remainingSec > 2 && elapsedSec >= thresholdSec;
  return { shouldWarn, elapsedSec, remainingSec, totalSec };
}

