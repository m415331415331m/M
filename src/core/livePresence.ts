export interface ConnectedUserPresenceDto {
  userId: number;
  fullName: string;
  email: string;
  phone: string;
  roleCode: string;
  driverId: number | null;
  storeIds: number[];
  portal: string;
  connectedAt: string;
  socketCount: number;
}

export interface LivePresenceSummary {
  totalSockets: number;
  uniqueUsers: number;
  customers: number;
  merchants: number;
  drivers: number;
  admins: number;
  connectedUserIds: number[];
  connectedDriverIds: number[];
  connectedStoreIds: number[];
  connectedCustomers: ConnectedUserPresenceDto[];
  connectedDrivers: ConnectedUserPresenceDto[];
  connectedMerchants: ConnectedUserPresenceDto[];
  connectedAdmins: ConnectedUserPresenceDto[];
}

export interface RawSocketPresenceEntry {
  userId: number;
  fullName: string;
  email: string;
  phone: string;
  roleCode: string;
  driverId: number | null;
  storeIds: number[];
  portal: string;
  connectedAt: string;
  isOpen: boolean;
}

function normalizeRole(roleCode: string): string {
  const upper = String(roleCode || '').trim().toUpperCase();
  return upper === 'COURIER' ? 'DRIVER' : upper;
}

export function buildPresenceSummary(entries: readonly RawSocketPresenceEntry[]): LivePresenceSummary {
  const userMap = new Map<number, ConnectedUserPresenceDto>();
  const driverIds = new Set<number>();
  const storeIds = new Set<number>();

  let totalSockets = 0;
  for (const entry of entries) {
    if (!entry.isOpen) continue;
    totalSockets += 1;

    const roleCode = normalizeRole(entry.roleCode);
    if (entry.userId <= 0 || roleCode === 'GUEST') continue;

    if (entry.driverId) driverIds.add(entry.driverId);
    for (const sid of entry.storeIds) {
      if (Number.isInteger(sid) && sid > 0) storeIds.add(sid);
    }

    const existing = userMap.get(entry.userId);
    if (!existing) {
      userMap.set(entry.userId, {
        userId: entry.userId,
        fullName: entry.fullName || '',
        email: entry.email || '',
        phone: entry.phone || '',
        roleCode,
        driverId: entry.driverId ?? null,
        storeIds: Array.from(new Set(entry.storeIds)),
        portal: entry.portal || 'web',
        connectedAt: entry.connectedAt,
        socketCount: 1,
      });
    } else {
      existing.socketCount += 1;
      if (entry.driverId && !existing.driverId) existing.driverId = entry.driverId;
      for (const sid of entry.storeIds) {
        if (!existing.storeIds.includes(sid)) existing.storeIds.push(sid);
      }
      if (entry.connectedAt < existing.connectedAt) {
        existing.connectedAt = entry.connectedAt;
      }
      if (entry.portal && existing.portal && !existing.portal.includes(entry.portal)) {
        existing.portal = `${existing.portal}, ${entry.portal}`;
      }
    }
  }

  const allUsers = Array.from(userMap.values()).sort((a, b) => b.connectedAt.localeCompare(a.connectedAt));
  const connectedCustomers = allUsers.filter((u) => u.roleCode === 'CUSTOMER');
  const connectedMerchants = allUsers.filter((u) => u.roleCode === 'MERCHANT' || u.roleCode === 'MERCHANT_STAFF');
  const connectedDrivers = allUsers.filter((u) => u.roleCode === 'DRIVER');
  const connectedAdmins = allUsers.filter((u) => u.roleCode === 'ADMIN' || u.roleCode === 'SUPER_ADMIN');

  return {
    totalSockets,
    uniqueUsers: allUsers.length,
    customers: connectedCustomers.length,
    merchants: connectedMerchants.length,
    drivers: connectedDrivers.length,
    admins: connectedAdmins.length,
    connectedUserIds: allUsers.map((u) => u.userId),
    connectedDriverIds: Array.from(driverIds),
    connectedStoreIds: Array.from(storeIds),
    connectedCustomers,
    connectedDrivers,
    connectedMerchants,
    connectedAdmins,
  };
}

export class TokenReconnectCoordinator {
  private lastToken: string | null = null;
  private subscribers = new Set<(token: string | null) => void>();

  setToken(token: string | null): boolean {
    const normalized = token ? String(token) : null;
    if (normalized === this.lastToken) return false;
    this.lastToken = normalized;
    for (const cb of this.subscribers) {
      cb(normalized);
    }
    return true;
  }

  getToken(): string | null {
    return this.lastToken;
  }

  subscribe(cb: (token: string | null) => void): () => void {
    this.subscribers.add(cb);
    return () => {
      this.subscribers.delete(cb);
    };
  }

  getSubscriberCount(): number {
    return this.subscribers.size;
  }
}

export function shouldFallbackToOfflineCache(options: {
  method: string;
  swr?: boolean;
  useCacheOnOffline?: boolean;
}): boolean {
  if (options.method.toUpperCase() !== 'GET') return false;
  if (options.useCacheOnOffline === false) return false;
  if (options.swr === false) return false;
  return true;
}
