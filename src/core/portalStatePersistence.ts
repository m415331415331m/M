export type PortalScope = 'admin' | 'merchant' | 'sysadmin' | 'customer';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const TOKEN_PREFIX = 'wesal_portal_token_v1:';
const TAB_PREFIX = 'wesal_portal_tab_v1:';

export function resolvePortalScope(pathname: string): PortalScope {
  const clean = pathname.trim().toLowerCase();
  if (clean.startsWith('/admin')) return 'admin';
  if (clean.startsWith('/merchant') || clean.startsWith('/kds')) return 'merchant';
  if (clean.startsWith('/sysadmin')) return 'sysadmin';
  return 'customer';
}

export function getPortalTokenStorageKey(scope: PortalScope): string {
  return `${TOKEN_PREFIX}${scope}`;
}

export function getPortalTabStorageKey(scope: PortalScope): string {
  return `${TAB_PREFIX}${scope}`;
}

export function persistPortalToken(
  scope: PortalScope,
  token: string | null,
  sessionStore?: StorageLike | null,
  localStore?: StorageLike | null,
): void {
  const key = getPortalTokenStorageKey(scope);
  const clean = token?.trim() || null;
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      if (clean) {
        store.setItem(key, clean);
      } else {
        store.removeItem(key);
      }
    } catch {
      // ignore storage quota/privacy mode failures
    }
  }
}

export function readPersistedPortalToken(
  scope: PortalScope,
  sessionStore?: StorageLike | null,
  localStore?: StorageLike | null,
): string | null {
  const key = getPortalTokenStorageKey(scope);
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      const val = store.getItem(key)?.trim();
      if (val) return val;
    } catch {
      // ignore storage access errors
    }
  }
  return null;
}

export function readPersistedTab<T extends string>(
  scope: PortalScope,
  allowedTabs: readonly T[],
  fallbackTab: T,
  hash?: string,
  sessionStore?: StorageLike | null,
  localStore?: StorageLike | null,
): T {
  const allowed = new Set<string>(allowedTabs);
  if (hash) {
    const cleanHash = hash.replace(/^#/, '');
    const params = new URLSearchParams(cleanHash);
    const fromParam = params.get('tab');
    if (fromParam && allowed.has(fromParam)) {
      return fromParam as T;
    }
    if (cleanHash && allowed.has(cleanHash)) {
      return cleanHash as T;
    }
  }

  const key = getPortalTabStorageKey(scope);
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      const val = store.getItem(key)?.trim();
      if (val && allowed.has(val)) {
        return val as T;
      }
    } catch {
      // ignore
    }
  }
  return fallbackTab;
}

export function persistActiveTab(
  scope: PortalScope,
  tab: string,
  sessionStore?: StorageLike | null,
  localStore?: StorageLike | null,
): void {
  const key = getPortalTabStorageKey(scope);
  for (const store of [sessionStore, localStore]) {
    if (!store) continue;
    try {
      store.setItem(key, tab);
    } catch {
      // ignore
    }
  }
}

export function isUnauthorizedHttpError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const status = (err as { status?: unknown }).status;
  return status === 401 || status === 403;
}
