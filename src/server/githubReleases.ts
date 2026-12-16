export const OFFICIAL_GITHUB_REPO = 'm415331415331m/M';
export const DEFAULT_APK_ASSET_NAME = 'MAWASIL-Mobile.apk';
export const DEFAULT_EXE_ASSET_NAME = 'MAWASIL-Desktop-Setup.exe';

export const DEFAULT_MOBILE_APK_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_APK_ASSET_NAME}`;
export const DEFAULT_DESKTOP_EXE_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_EXE_ASSET_NAME}`;
export const DEFAULT_RELEASES_PAGE_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest`;

export interface LiveGithubReleaseMeta {
  tagName?: string;
  publishedAt?: string;
  releaseUrl?: string;
  apkAssetUrl?: string;
  apkSizeBytes?: number;
  exeAssetUrl?: string;
  exeSizeBytes?: number;
}

interface GithubReleaseApiAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

interface GithubReleaseApiResponse {
  tag_name?: string;
  published_at?: string;
  html_url?: string;
  assets?: GithubReleaseApiAsset[];
}

export function extractSafeHttpUrl(candidate: unknown): string {
  const raw = typeof candidate === 'string' ? candidate.trim() : '';
  if (!raw) return '';
  if (raw.startsWith('https://') || raw.startsWith('http://') || raw.startsWith('/')) {
    return raw;
  }
  return '';
}

export function mergeAppVersionsWithRelease(
  stored: Record<string, any> | undefined | null,
  liveRelease?: LiveGithubReleaseMeta | null,
): Record<string, any> {
  const base = stored && typeof stored === 'object' ? stored : {};
  const mobileStored = (base.mobileAndroid ?? base.customerAndroid ?? base.driverAndroid ?? {}) as Record<string, any>;
  const desktopStored = (base.desktopWindows ?? base.windowsDesktop ?? {}) as Record<string, any>;

  const mobileCustomUrl = extractSafeHttpUrl(mobileStored.downloadUrl || mobileStored.apkUrl);
  const desktopCustomUrl = extractSafeHttpUrl(desktopStored.downloadUrl || desktopStored.installerUrl);

  const resolvedMobileUrl = mobileCustomUrl || liveRelease?.apkAssetUrl || DEFAULT_MOBILE_APK_URL;
  const resolvedDesktopUrl = desktopCustomUrl || liveRelease?.exeAssetUrl || DEFAULT_DESKTOP_EXE_URL;

  const liveVersionClean = liveRelease?.tagName
    ? liveRelease.tagName.replace(/^v/i, '').split('-')[0] || undefined
    : undefined;

  return {
    ...base,
    releasesPageUrl: liveRelease?.releaseUrl || DEFAULT_RELEASES_PAGE_URL,
    latestTag: liveRelease?.tagName || mobileStored.releaseTag || undefined,
    publishedAt: liveRelease?.publishedAt || undefined,
    mobileAndroid: {
      version: mobileStored.version || liveVersionClean || '2.1.0',
      releaseTag: liveRelease?.tagName || mobileStored.releaseTag || undefined,
      buildCode: mobileStored.buildCode ?? mobileStored.build ?? 3,
      minRequired: mobileStored.minRequired || '2.0.0',
      packageId: mobileStored.packageId || 'com.mawasil.app',
      downloadUrl: resolvedMobileUrl,
      apkUrl: resolvedMobileUrl,
      fileSizeBytes: liveRelease?.apkSizeBytes || mobileStored.fileSizeBytes || undefined,
      releaseNotes:
        mobileStored.releaseNotes ||
        'Unified Customer + Driver Android app with automatic role routing, SecureStore, offline GPS & KYC onboarding',
    },
    desktopWindows: {
      version: desktopStored.version || liveVersionClean || '2.1.0',
      releaseTag: liveRelease?.tagName || desktopStored.releaseTag || undefined,
      build: desktopStored.build ?? 3,
      channel: desktopStored.channel || 'stable',
      packageId: desktopStored.packageId || 'com.mawasil.desktop',
      downloadUrl: resolvedDesktopUrl,
      installerUrl: resolvedDesktopUrl,
      fileSizeBytes: liveRelease?.exeSizeBytes || desktopStored.fileSizeBytes || undefined,
      releaseNotes:
        desktopStored.releaseNotes ||
        'Unified Merchant + KDS + Operations Admin + SysAdmin desktop console',
    },
    webPortal: base.webPortal || { version: '2.1.0', releaseNotes: 'Customer & Corporate Public Web Storefront' },
    centralApi: base.centralApi || { version: '2.1.0', schema: 'v2-enterprise' },
  };
}

let cachedRelease: { fetchedAt: number; data: LiveGithubReleaseMeta | null } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

export async function getLatestGithubReleaseMeta(): Promise<LiveGithubReleaseMeta | null> {
  const now = Date.now();
  if (cachedRelease && now - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return cachedRelease.data;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`https://api.github.com/repos/${OFFICIAL_GITHUB_REPO}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'MAWASIL-GOLD-Server/2.1',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      cachedRelease = { fetchedAt: now, data: cachedRelease?.data ?? null };
      return cachedRelease.data;
    }
    const payload = (await res.json()) as GithubReleaseApiResponse;
    const assets = Array.isArray(payload.assets) ? payload.assets : [];
    const apkAsset =
      assets.find((a) => a.name === DEFAULT_APK_ASSET_NAME) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk'));
    const exeAsset =
      assets.find((a) => a.name === DEFAULT_EXE_ASSET_NAME) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'));

    const meta: LiveGithubReleaseMeta = {
      tagName: payload.tag_name,
      publishedAt: payload.published_at,
      releaseUrl: payload.html_url || DEFAULT_RELEASES_PAGE_URL,
      apkAssetUrl: extractSafeHttpUrl(apkAsset?.browser_download_url) || DEFAULT_MOBILE_APK_URL,
      apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : undefined,
      exeAssetUrl: extractSafeHttpUrl(exeAsset?.browser_download_url) || DEFAULT_DESKTOP_EXE_URL,
      exeSizeBytes: typeof exeAsset?.size === 'number' ? exeAsset.size : undefined,
    };
    cachedRelease = { fetchedAt: now, data: meta };
    return meta;
  } catch {
    cachedRelease = { fetchedAt: now, data: cachedRelease?.data ?? null };
    return cachedRelease.data;
  } finally {
    clearTimeout(timeout);
  }
}
