export type WebPortalEntryMode = 'development' | 'testing' | 'production';

export function resolveWebPortalEntryMode(
  overrideMode?: string | null,
  isProdBuild?: boolean,
): WebPortalEntryMode {
  const raw = String(overrideMode ?? '').trim().toLowerCase();
  if (raw === 'production' || raw === 'prod') return 'production';
  if (raw === 'testing' || raw === 'test') return 'testing';
  if (raw === 'development' || raw === 'dev') return 'development';
  return isProdBuild ? 'production' : 'development';
}

export function getActiveWebPortalEntryMode(): WebPortalEntryMode {
  const env = (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {};
  const rawFlag = typeof env.VITE_WEB_PORTAL_ENTRY_MODE === 'string' ? env.VITE_WEB_PORTAL_ENTRY_MODE : undefined;
  const isProdBuild = Boolean(env.PROD);
  return resolveWebPortalEntryMode(rawFlag, isProdBuild);
}

export function isWebSystemPortalsEnabled(mode: WebPortalEntryMode = getActiveWebPortalEntryMode()): boolean {
  return mode === 'development' || mode === 'testing';
}
