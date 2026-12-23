export interface PeriodicSyncContext {
  isForeground: boolean;
  isHidden?: boolean;
  hasInFlightRequest?: boolean;
}

/**
 * Determines whether a periodic background catalog sync should run.
 * Works identically for unauthenticated guest shoppers and signed-in users.
 */
export function shouldRunPeriodicSync(ctx: PeriodicSyncContext): boolean {
  if (!ctx.isForeground) return false;
  if (ctx.isHidden) return false;
  if (ctx.hasInFlightRequest) return false;
  return true;
}

/**
 * Silent refresh state calculator: once existing items are loaded (> 0),
 * never revert to a blocking full-screen loader or skeleton flash.
 */
export function computeSilentRefreshState(existingCount: number, isInitialMount: boolean): {
  showBlockingLoader: boolean;
  showInlineSpinner: boolean;
} {
  if (existingCount > 0) {
    return { showBlockingLoader: false, showInlineSpinner: true };
  }
  return { showBlockingLoader: isInitialMount, showInlineSpinner: !isInitialMount };
}

/**
 * Merges freshly fetched stores with existing ones cleanly, avoiding duplicates
 * and removing stores that were deactivated or rejected.
 */
export function mergeActiveStores<T extends { id: number }>(freshStores: T[]): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const store of freshStores) {
    if (!seen.has(store.id)) {
      seen.add(store.id);
      out.push(store);
    }
  }
  return out;
}

/**
 * Computes responsive drawer width clamped safely for mobile viewports
 * and appropriate top safe-area clearance so the drawer header never collides
 * with system status/battery indicators.
 */
export function resolveDrawerGeometry(
  screenWidth: number,
  topInset: number,
  isAr: boolean,
): {
  drawerWidth: number;
  offscreenX: number;
  heroPaddingTop: number;
} {
  const safeWidth = Math.max(300, Math.round(screenWidth || 360));
  const drawerWidth = Math.min(278, Math.round(safeWidth * 0.75));
  const offscreenX = isAr ? drawerWidth : -drawerWidth;
  const heroPaddingTop = Math.max(Math.round((topInset || 0) + 10), 16);
  return { drawerWidth, offscreenX, heroPaddingTop };
}
