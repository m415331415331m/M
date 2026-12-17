export const OFFICIAL_GITHUB_REPO = 'm415331415331m/M';

export const DEFAULT_CUSTOMER_APK_ASSET_NAME = 'MAWASIL-Customer.apk';
export const DEFAULT_CUSTOMER_IOS_ASSET_NAME = 'MAWASIL-Customer-iOS.ipa';
export const DEFAULT_DRIVER_APK_ASSET_NAME = 'MAWASIL-Driver.apk';
export const DEFAULT_DRIVER_IOS_ASSET_NAME = 'MAWASIL-Driver-iOS.ipa';
export const DEFAULT_EXE_ASSET_NAME = 'MAWASIL-Desktop-Setup.exe';

// Backward-compatible constants
export const DEFAULT_APK_ASSET_NAME = DEFAULT_CUSTOMER_APK_ASSET_NAME;
export const DEFAULT_IOS_ASSET_NAME = DEFAULT_CUSTOMER_IOS_ASSET_NAME;

export const DEFAULT_CUSTOMER_APK_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_CUSTOMER_APK_ASSET_NAME}`;
export const DEFAULT_CUSTOMER_IOS_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_CUSTOMER_IOS_ASSET_NAME}`;
export const DEFAULT_DRIVER_APK_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_DRIVER_APK_ASSET_NAME}`;
export const DEFAULT_DRIVER_IOS_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_DRIVER_IOS_ASSET_NAME}`;
export const DEFAULT_DESKTOP_EXE_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest/download/${DEFAULT_EXE_ASSET_NAME}`;

export const DEFAULT_MOBILE_APK_URL = DEFAULT_CUSTOMER_APK_URL;
export const DEFAULT_IOS_IPA_URL = DEFAULT_CUSTOMER_IOS_URL;
export const DEFAULT_RELEASES_PAGE_URL = `https://github.com/${OFFICIAL_GITHUB_REPO}/releases/latest`;

export interface LiveGithubReleaseMeta {
  tagName?: string;
  publishedAt?: string;
  releaseUrl?: string;
  customerApkUrl?: string;
  customerApkSizeBytes?: number;
  customerIpaUrl?: string;
  customerIpaSizeBytes?: number;
  driverApkUrl?: string;
  driverApkSizeBytes?: number;
  driverIpaUrl?: string;
  driverIpaSizeBytes?: number;
  exeAssetUrl?: string;
  exeSizeBytes?: number;
}

interface GithubReleaseApiAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
}

interface GithubReleaseApiResponse {
  draft?: boolean;
  prerelease?: boolean;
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

function isAutoManagedGithubReleaseUrl(url: string): boolean {
  if (!url) return true;
  return (
    url === DEFAULT_CUSTOMER_APK_URL ||
    url === DEFAULT_CUSTOMER_IOS_URL ||
    url === DEFAULT_DRIVER_APK_URL ||
    url === DEFAULT_DRIVER_IOS_URL ||
    url === DEFAULT_DESKTOP_EXE_URL ||
    url.startsWith(`https://github.com/${OFFICIAL_GITHUB_REPO}/releases/`)
  );
}

export function mergeAppVersionsWithRelease(
  stored: Record<string, any> | undefined | null,
  liveRelease?: LiveGithubReleaseMeta | null,
): Record<string, any> {
  const base = stored && typeof stored === 'object' ? stored : {};

  const custAndStored = (base.customerAndroid ?? {}) as Record<string, any>;
  const custIosStored = (base.customerIos ?? {}) as Record<string, any>;
  const drvAndStored = (base.driverAndroid ?? {}) as Record<string, any>;
  const drvIosStored = (base.driverIos ?? {}) as Record<string, any>;
  const desktopStored = (base.desktopWindows ?? base.windowsDesktop ?? {}) as Record<string, any>;

  const custAndCustomRaw = extractSafeHttpUrl(custAndStored.downloadUrl || custAndStored.apkUrl);
  const custIosCustomRaw = extractSafeHttpUrl(custIosStored.downloadUrl || custIosStored.ipaUrl);
  const drvAndCustomRaw = extractSafeHttpUrl(drvAndStored.downloadUrl || drvAndStored.apkUrl);
  const drvIosCustomRaw = extractSafeHttpUrl(drvIosStored.downloadUrl || drvIosStored.ipaUrl);
  const desktopCustomRaw = extractSafeHttpUrl(desktopStored.downloadUrl || desktopStored.installerUrl);

  const resolvedCustApkUrl =
    (isAutoManagedGithubReleaseUrl(custAndCustomRaw) ? '' : custAndCustomRaw) ||
    liveRelease?.customerApkUrl ||
    DEFAULT_CUSTOMER_APK_URL;
  const resolvedCustIpaUrl =
    (isAutoManagedGithubReleaseUrl(custIosCustomRaw) ? '' : custIosCustomRaw) ||
    liveRelease?.customerIpaUrl ||
    DEFAULT_CUSTOMER_IOS_URL;
  const resolvedDrvApkUrl =
    (isAutoManagedGithubReleaseUrl(drvAndCustomRaw) ? '' : drvAndCustomRaw) ||
    liveRelease?.driverApkUrl ||
    DEFAULT_DRIVER_APK_URL;
  const resolvedDrvIpaUrl =
    (isAutoManagedGithubReleaseUrl(drvIosCustomRaw) ? '' : drvIosCustomRaw) ||
    liveRelease?.driverIpaUrl ||
    DEFAULT_DRIVER_IOS_URL;
  const resolvedDesktopUrl =
    (isAutoManagedGithubReleaseUrl(desktopCustomRaw) ? '' : desktopCustomRaw) ||
    liveRelease?.exeAssetUrl ||
    DEFAULT_DESKTOP_EXE_URL;

  const liveVersionClean = liveRelease?.tagName
    ? liveRelease.tagName.replace(/^v/i, '').split('-')[0] || undefined
    : undefined;

  const customerAndroid = {
    version: liveVersionClean || custAndStored.version || '2.2.0',
    releaseTag: liveRelease?.tagName || custAndStored.releaseTag || undefined,
    buildCode: custAndStored.buildCode ?? custAndStored.build ?? 4,
    minRequired: custAndStored.minRequired || '2.0.0',
    packageId: custAndStored.packageId || 'com.mawasil.customer',
    downloadUrl: resolvedCustApkUrl,
    apkUrl: resolvedCustApkUrl,
    fileSizeBytes: liveRelease?.customerApkSizeBytes || custAndStored.fileSizeBytes || undefined,
    releaseNotes:
      custAndStored.releaseNotes ||
      'Standalone MAWASIL Customer Android APK with biometric unlock, 30-day session persistence, stores, cart & live GPS order tracking',
  };

  const customerIos = {
    version: liveVersionClean || custIosStored.version || '2.2.0',
    releaseTag: liveRelease?.tagName || custIosStored.releaseTag || undefined,
    buildNumber: custIosStored.buildNumber ?? 4,
    bundleIdentifier: custIosStored.bundleIdentifier || 'com.mawasil.customer',
    downloadUrl: resolvedCustIpaUrl,
    ipaUrl: resolvedCustIpaUrl,
    fileSizeBytes: liveRelease?.customerIpaSizeBytes || custIosStored.fileSizeBytes || undefined,
    releaseNotes:
      custIosStored.releaseNotes ||
      'Standalone MAWASIL Customer Apple iOS IPA with Face ID / Touch ID lock, 30-day saved login & instant ordering',
  };

  const driverAndroid = {
    version: liveVersionClean || drvAndStored.version || '2.2.0',
    releaseTag: liveRelease?.tagName || drvAndStored.releaseTag || undefined,
    buildCode: drvAndStored.buildCode ?? drvAndStored.build ?? 4,
    minRequired: drvAndStored.minRequired || '2.0.0',
    packageId: drvAndStored.packageId || 'com.mawasil.driver',
    downloadUrl: resolvedDrvApkUrl,
    apkUrl: resolvedDrvApkUrl,
    fileSizeBytes: liveRelease?.driverApkSizeBytes || drvAndStored.fileSizeBytes || undefined,
    releaseNotes:
      drvAndStored.releaseNotes ||
      'Standalone MAWASIL Driver Android APK with dispatch radar, background GPS, KYC onboarding, OTP handover & earnings wallet',
  };

  const driverIos = {
    version: liveVersionClean || drvIosStored.version || '2.2.0',
    releaseTag: liveRelease?.tagName || drvIosStored.releaseTag || undefined,
    buildNumber: drvIosStored.buildNumber ?? 4,
    bundleIdentifier: drvIosStored.bundleIdentifier || 'com.mawasil.driver',
    downloadUrl: resolvedDrvIpaUrl,
    ipaUrl: resolvedDrvIpaUrl,
    fileSizeBytes: liveRelease?.driverIpaSizeBytes || drvIosStored.fileSizeBytes || undefined,
    releaseNotes:
      drvIosStored.releaseNotes ||
      'Standalone MAWASIL Driver Apple iOS IPA with Face ID lock, live dispatch alerts, GPS telemetry & instant earnings',
  };

  const desktopWindows = {
    version: liveVersionClean || desktopStored.version || '2.2.0',
    releaseTag: liveRelease?.tagName || desktopStored.releaseTag || undefined,
    build: desktopStored.build ?? 4,
    channel: desktopStored.channel || 'stable',
    packageId: desktopStored.packageId || 'com.mawasil.desktop',
    downloadUrl: resolvedDesktopUrl,
    installerUrl: resolvedDesktopUrl,
    fileSizeBytes: liveRelease?.exeSizeBytes || desktopStored.fileSizeBytes || undefined,
    releaseNotes:
      desktopStored.releaseNotes ||
      'Unified Merchant + KDS + Operations Admin + SysAdmin desktop console',
  };

  return {
    ...base,
    releasesPageUrl: liveRelease?.releaseUrl || DEFAULT_RELEASES_PAGE_URL,
    latestTag: liveRelease?.tagName || custAndStored.releaseTag || undefined,
    publishedAt: liveRelease?.publishedAt || undefined,
    autoUpdatedFromRepo: OFFICIAL_GITHUB_REPO,
    customerAndroid,
    customerIos,
    driverAndroid,
    driverIos,
    mobileAndroid: customerAndroid,
    mobileIos: customerIos,
    desktopWindows,
    webPortal: base.webPortal || { version: '2.2.0', releaseNotes: 'Customer & Corporate Public Web Storefront' },
    centralApi: base.centralApi || { version: '2.2.0', schema: 'v2-enterprise' },
  };
}

let cachedRelease: { fetchedAt: number; data: LiveGithubReleaseMeta | null } | null = null;
const CACHE_TTL_MS = 30 * 1000;

export async function getLatestGithubReleaseMeta(options?: { forceRefresh?: boolean }): Promise<LiveGithubReleaseMeta | null> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedRelease && now - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return cachedRelease.data;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(`https://api.github.com/repos/${OFFICIAL_GITHUB_REPO}/releases?per_page=8`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'MAWASIL-GOLD-Server/2.2',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      cachedRelease = { fetchedAt: now, data: cachedRelease?.data ?? null };
      return cachedRelease.data;
    }
    const list = (await res.json()) as GithubReleaseApiResponse[];
    const releases = Array.isArray(list) ? list.filter((r) => !r.draft && !r.prerelease) : [];
    const newestWithAssets =
      releases.find((r) =>
        (r.assets || []).some((a) => {
          const n = String(a.name || '').toLowerCase();
          return n.endsWith('.apk') || n.endsWith('.ipa') || n.endsWith('.exe');
        }),
      ) ?? releases[0];

    if (!newestWithAssets) {
      cachedRelease = { fetchedAt: now, data: cachedRelease?.data ?? null };
      return cachedRelease.data;
    }

    const assets = Array.isArray(newestWithAssets.assets) ? newestWithAssets.assets : [];
    const custApk =
      assets.find((a) => a.name === DEFAULT_CUSTOMER_APK_ASSET_NAME) ??
      assets.find((a) => /customer.*\.apk$/i.test(String(a.name || ''))) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk') && !/driver/i.test(String(a.name || '')));
    const custIpa =
      assets.find((a) => a.name === DEFAULT_CUSTOMER_IOS_ASSET_NAME) ??
      assets.find((a) => /customer.*\.ipa$/i.test(String(a.name || ''))) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.ipa') && !/driver/i.test(String(a.name || '')));
    const drvApk =
      assets.find((a) => a.name === DEFAULT_DRIVER_APK_ASSET_NAME) ??
      assets.find((a) => /driver.*\.apk$/i.test(String(a.name || '')));
    const drvIpa =
      assets.find((a) => a.name === DEFAULT_DRIVER_IOS_ASSET_NAME) ??
      assets.find((a) => /driver.*\.ipa$/i.test(String(a.name || '')));
    const exeAsset =
      assets.find((a) => a.name === DEFAULT_EXE_ASSET_NAME) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'));

    const meta: LiveGithubReleaseMeta = {
      tagName: newestWithAssets.tag_name,
      publishedAt: newestWithAssets.published_at,
      releaseUrl: newestWithAssets.html_url || DEFAULT_RELEASES_PAGE_URL,
      customerApkUrl: extractSafeHttpUrl(custApk?.browser_download_url) || DEFAULT_CUSTOMER_APK_URL,
      customerApkSizeBytes: typeof custApk?.size === 'number' ? custApk.size : undefined,
      customerIpaUrl: extractSafeHttpUrl(custIpa?.browser_download_url) || DEFAULT_CUSTOMER_IOS_URL,
      customerIpaSizeBytes: typeof custIpa?.size === 'number' ? custIpa.size : undefined,
      driverApkUrl: extractSafeHttpUrl(drvApk?.browser_download_url) || DEFAULT_DRIVER_APK_URL,
      driverApkSizeBytes: typeof drvApk?.size === 'number' ? drvApk.size : undefined,
      driverIpaUrl: extractSafeHttpUrl(drvIpa?.browser_download_url) || DEFAULT_DRIVER_IOS_URL,
      driverIpaSizeBytes: typeof drvIpa?.size === 'number' ? drvIpa.size : undefined,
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
