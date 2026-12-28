export interface LiveCatalogStoreLike {
  id: number;
  isOpen?: boolean;
  isTemporarilyClosed?: boolean;
  isActive?: boolean;
  verificationStatus?: string | null;
  merchantStatus?: string | null;
}

export interface LiveCatalogProductLike {
  id: number;
  isAvailable?: boolean | null;
  stockQty?: number | string | null;
  isApproved?: boolean | null;
  verificationStatus?: string | null;
  approvalStatus?: string | null;
}

/**
 * Ensures customer store lists never display unapproved or deactivated stores.
 * Approved stores that are temporarily closed remain present with accurate isOpen state
 * so open/close status changes reflect live in real time.
 */
export function filterVisibleCustomerStores<T extends LiveCatalogStoreLike>(stores: readonly T[]): T[] {
  return stores.filter((store) => {
    if (store.isActive === false) return false;
    const status = store.verificationStatus ?? store.merchantStatus;
    if (typeof status === 'string' && status.trim().length > 0 && status.toUpperCase() !== 'APPROVED') {
      return false;
    }
    return true;
  });
}

/**
 * Ensures customer menus never display unavailable, out-of-stock, or unapproved products.
 */
export function filterVisibleCustomerProducts<T extends LiveCatalogProductLike>(products: readonly T[]): T[] {
  return products.filter((product) => {
    if (product.isAvailable === false) return false;
    if (product.isApproved === false) return false;
    const approval = product.verificationStatus ?? product.approvalStatus;
    if (typeof approval === 'string' && approval.trim().length > 0 && approval.toUpperCase() !== 'APPROVED') {
      return false;
    }
    const qty = Number(product.stockQty ?? 0);
    if (!Number.isFinite(qty) || qty <= 0) return false;
    return true;
  });
}

/**
 * Mirrors Website catalog behavior for store menus: keeps all approved products
 * visible (rendering out-of-stock / unavailable items with a disabled button)
 * while still blocking unapproved items.
 */
export function filterCustomerMenuProducts<T extends LiveCatalogProductLike>(products: readonly T[]): T[] {
  return products.filter((product) => {
    if (product.isApproved === false) return false;
    const approval = product.verificationStatus ?? product.approvalStatus;
    if (typeof approval === 'string' && approval.trim().length > 0 && approval.toUpperCase() !== 'APPROVED') {
      return false;
    }
    return true;
  });
}

/**
 * Aligns an open store detail object with the authoritative public store list status
 * (which accounts for merchant-level open/close and temporary closures).
 */
export function syncOpenStoreStatus<T extends { id: number; isOpen: boolean; isTemporarilyClosed?: boolean }>(
  detailStore: T,
  catalogStores: readonly { id: number; isOpen: boolean; isTemporarilyClosed?: boolean }[],
): T {
  const match = catalogStores.find((s) => s.id === detailStore.id);
  if (!match) return detailStore;
  const nextTempClosed = match.isTemporarilyClosed ?? detailStore.isTemporarilyClosed;
  if (detailStore.isOpen === match.isOpen && detailStore.isTemporarilyClosed === nextTempClosed) {
    return detailStore;
  }
  return {
    ...detailStore,
    isOpen: match.isOpen,
    isTemporarilyClosed: nextTempClosed,
  };
}

/**
 * Rejects stale out-of-order network responses so slower earlier requests
 * can never overwrite newer catalog or menu data.
 */
export function shouldApplyCatalogResponse(requestSeq: number, latestAppliedSeq: number): boolean {
  return requestSeq >= latestAppliedSeq;
}

/**
 * Detects when an open store has been deleted or unapproved on the server.
 */
export function isStoreDetailRemovedError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { status?: unknown; message?: unknown };
  const status = typeof record.status === 'number' ? record.status : undefined;
  if (status === 404 || status === 403) return true;
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    msg.includes('store not found') ||
    msg.includes('المتجر غير موجود') ||
    msg.includes('not approved') ||
    msg.includes('غير معتمد')
  );
}

/**
 * Deduplicates rapid bursts of real-time catalog invalidation events without
 * dropping a trailing update that arrives while a fetch is already in flight.
 */
export function createCoalescedRunner(
  run: () => void | Promise<void>,
  delayMs = 180,
  maxWaitMs = 700,
) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let firstScheduledAt = 0;
  let running = false;
  let rerunRequested = false;
  let cancelled = false;

  const execute = async () => {
    if (cancelled) return;
    if (running) {
      rerunRequested = true;
      return;
    }
    running = true;
    firstScheduledAt = 0;
    try {
      await run();
    } finally {
      running = false;
      if (rerunRequested && !cancelled) {
        rerunRequested = false;
        schedule();
      }
    }
  };

  const schedule = () => {
    if (cancelled) return;
    if (running) {
      rerunRequested = true;
      return;
    }
    const now = Date.now();
    if (!firstScheduledAt) {
      firstScheduledAt = now;
    }
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    const elapsed = now - firstScheduledAt;
    const wait = elapsed >= maxWaitMs ? 0 : Math.min(delayMs, maxWaitMs - elapsed);
    timer = setTimeout(() => {
      timer = null;
      void execute();
    }, wait);
  };

  const flushNow = () => {
    if (cancelled) return;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    void execute();
  };

  const cancel = () => {
    cancelled = true;
    rerunRequested = false;
    firstScheduledAt = 0;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  return { schedule, flushNow, cancel };
}

export type StoreMenuViewState = 'loading' | 'error' | 'empty' | 'filtered_empty' | 'list';

/**
 * Guarantees store menus never show an empty state before the authoritative API
 * fetch completes for the current store, and never disguise a network/server error
 * as an empty menu.
 */
export function resolveStoreMenuViewState(params: {
  selectedStoreSlug: string | null;
  detailLoadedSlug: string | null;
  detailLoading: boolean;
  detailNetworkError: string;
  visibleProductsCount: number;
  filteredProductsCount: number;
}): StoreMenuViewState {
  const hasLoadedCurrentStore =
    Boolean(params.selectedStoreSlug) && params.detailLoadedSlug === params.selectedStoreSlug;

  if (params.detailNetworkError && (!hasLoadedCurrentStore || params.visibleProductsCount === 0)) {
    return 'error';
  }
  if (!hasLoadedCurrentStore || (params.detailLoading && params.visibleProductsCount === 0)) {
    return 'loading';
  }
  if (params.visibleProductsCount === 0) {
    return 'empty';
  }
  if (params.filteredProductsCount === 0) {
    return 'filtered_empty';
  }
  return 'list';
}

