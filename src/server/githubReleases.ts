export const OFFICIAL_GITHUB_REPO = 'm415331415331m/M';

export const DEFAULT_CUSTOMER_APK_ASSET_NAME = 'WESAL-Customer.apk';
export const DEFAULT_CUSTOMER_AAB_ASSET_NAME = 'WESAL-Customer.aab';
export const DEFAULT_CUSTOMER_IOS_ASSET_NAME = 'WESAL-Customer-iOS.ipa';
export const DEFAULT_DRIVER_APK_ASSET_NAME = 'WESAL-Driver.apk';
export const DEFAULT_DRIVER_AAB_ASSET_NAME = 'WESAL-Driver.aab';
export const DEFAULT_DRIVER_IOS_ASSET_NAME = 'WESAL-Driver-iOS.ipa';
export const DEFAULT_EXE_ASSET_NAME = 'WESAL-Desktop-Setup.exe';
export const DEFAULT_SHA256SUMS_ASSET_NAME = 'SHA256SUMS.txt';
export const DEFAULT_WEB_BUNDLE_ASSET_NAME = 'WESAL-Web-Production.tar.gz';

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
  releaseName?: string;
  publishedAt?: string;
  assetUpdatedAt?: string;
  releaseUrl?: string;
  customerApkUrl?: string;
  customerApkSizeBytes?: number;
  customerApkAvailable?: boolean;
  customerAabUrl?: string;
  customerAabSizeBytes?: number;
  customerIpaUrl?: string;
  customerIpaSizeBytes?: number;
  customerIpaAvailable?: boolean;
  driverApkUrl?: string;
  driverApkSizeBytes?: number;
  driverApkAvailable?: boolean;
  driverAabUrl?: string;
  driverAabSizeBytes?: number;
  driverIpaUrl?: string;
  driverIpaSizeBytes?: number;
  driverIpaAvailable?: boolean;
  exeAssetUrl?: string;
  exeSizeBytes?: number;
  exeAvailable?: boolean;
  sha256SumsUrl?: string;
  webBundleUrl?: string;
  webBundleSizeBytes?: number;
}

interface GithubReleaseApiAsset {
  name?: string;
  size?: number;
  updated_at?: string;
  browser_download_url?: string;
}

interface GithubReleaseApiResponse {
  draft?: boolean;
  prerelease?: boolean;
  name?: string;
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

function resolvePlatformAsset(params: {
  customRaw: string;
  liveUrl?: string;
  liveAvailable?: boolean;
  defaultUrl: string;
}): { url: string; available: boolean } {
  const customOverride = isAutoManagedGithubReleaseUrl(params.customRaw) ? '' : params.customRaw;
  if (customOverride) {
    return { url: customOverride, available: true };
  }
  if (params.liveAvailable === false) {
    return { url: '', available: false };
  }
  const url = params.liveUrl || params.defaultUrl;
  return { url, available: Boolean(url) };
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

  const custApkResolved = resolvePlatformAsset({
    customRaw: extractSafeHttpUrl(custAndStored.downloadUrl || custAndStored.apkUrl),
    liveUrl: liveRelease?.customerApkUrl,
    liveAvailable: liveRelease?.customerApkAvailable,
    defaultUrl: DEFAULT_CUSTOMER_APK_URL,
  });
  const custIpaResolved = resolvePlatformAsset({
    customRaw: extractSafeHttpUrl(custIosStored.downloadUrl || custIosStored.ipaUrl),
    liveUrl: liveRelease?.customerIpaUrl,
    liveAvailable: liveRelease?.customerIpaAvailable,
    defaultUrl: DEFAULT_CUSTOMER_IOS_URL,
  });
  const drvApkResolved = resolvePlatformAsset({
    customRaw: extractSafeHttpUrl(drvAndStored.downloadUrl || drvAndStored.apkUrl),
    liveUrl: liveRelease?.driverApkUrl,
    liveAvailable: liveRelease?.driverApkAvailable,
    defaultUrl: DEFAULT_DRIVER_APK_URL,
  });
  const drvIpaResolved = resolvePlatformAsset({
    customRaw: extractSafeHttpUrl(drvIosStored.downloadUrl || drvIosStored.ipaUrl),
    liveUrl: liveRelease?.driverIpaUrl,
    liveAvailable: liveRelease?.driverIpaAvailable,
    defaultUrl: DEFAULT_DRIVER_IOS_URL,
  });
  const desktopResolved = resolvePlatformAsset({
    customRaw: extractSafeHttpUrl(desktopStored.downloadUrl || desktopStored.installerUrl),
    liveUrl: liveRelease?.exeAssetUrl,
    liveAvailable: liveRelease?.exeAvailable,
    defaultUrl: DEFAULT_DESKTOP_EXE_URL,
  });

  const liveVersionClean = liveRelease?.tagName
    ? liveRelease.tagName.replace(/^v/i, '').split('-')[0] || undefined
    : undefined;

  const customerAndroid = {
    version: liveVersionClean || custAndStored.version || '2.4.0',
    releaseTag: liveRelease?.tagName || custAndStored.releaseTag || undefined,
    buildCode: custAndStored.buildCode ?? custAndStored.build ?? 5,
    minRequired: custAndStored.minRequired || '2.0.0',
    packageId: 'com.wesal.customer',
    available: custApkResolved.available,
    downloadUrl: custApkResolved.url,
    apkUrl: custApkResolved.url,
    aabUrl: extractSafeHttpUrl(liveRelease?.customerAabUrl) || undefined,
    aabSizeBytes: liveRelease?.customerAabSizeBytes || undefined,
    fileSizeBytes: custApkResolved.available ? liveRelease?.customerApkSizeBytes || custAndStored.fileSizeBytes || undefined : undefined,
    releaseNotes:
      'Standalone WESAL Customer Android APK with biometric unlock, light/dark mode, offline resilient queue, 30-day session & live GPS order tracking',
  };

  const customerIos = {
    version: liveVersionClean || custIosStored.version || '2.4.0',
    releaseTag: liveRelease?.tagName || custIosStored.releaseTag || undefined,
    buildNumber: custIosStored.buildNumber ?? 5,
    bundleIdentifier: 'com.wesal.customer',
    available: custIpaResolved.available,
    downloadUrl: custIpaResolved.url,
    ipaUrl: custIpaResolved.url,
    fileSizeBytes: custIpaResolved.available ? liveRelease?.customerIpaSizeBytes || custIosStored.fileSizeBytes || undefined : undefined,
    releaseNotes:
      'Standalone WESAL Customer Apple iOS IPA with Face ID / Touch ID lock, light/dark mode, 30-day saved login & instant ordering',
  };

  const driverAndroid = {
    version: liveVersionClean || drvAndStored.version || '2.4.0',
    releaseTag: liveRelease?.tagName || drvAndStored.releaseTag || undefined,
    buildCode: drvAndStored.buildCode ?? drvAndStored.build ?? 5,
    minRequired: drvAndStored.minRequired || '2.0.0',
    packageId: 'com.wesal.driver',
    available: drvApkResolved.available,
    downloadUrl: drvApkResolved.url,
    apkUrl: drvApkResolved.url,
    aabUrl: extractSafeHttpUrl(liveRelease?.driverAabUrl) || undefined,
    aabSizeBytes: liveRelease?.driverAabSizeBytes || undefined,
    fileSizeBytes: drvApkResolved.available ? liveRelease?.driverApkSizeBytes || drvAndStored.fileSizeBytes || undefined : undefined,
    releaseNotes:
      'Standalone WESAL Driver Android APK with dispatch radar, honest GPS freshness check, proof photo & OTP handover, light/dark mode & wallet',
  };

  const driverIos = {
    version: liveVersionClean || drvIosStored.version || '2.4.0',
    releaseTag: liveRelease?.tagName || drvIosStored.releaseTag || undefined,
    buildNumber: drvIosStored.buildNumber ?? 5,
    bundleIdentifier: 'com.wesal.driver',
    available: drvIpaResolved.available,
    downloadUrl: drvIpaResolved.url,
    ipaUrl: drvIpaResolved.url,
    fileSizeBytes: drvIpaResolved.available ? liveRelease?.driverIpaSizeBytes || drvIosStored.fileSizeBytes || undefined : undefined,
    releaseNotes:
      'Standalone WESAL Driver Apple iOS IPA with Face ID lock, live dispatch alerts, GPS telemetry & instant earnings',
  };

  const desktopWindows = {
    version: liveVersionClean || desktopStored.version || '2.4.0',
    releaseTag: liveRelease?.tagName || desktopStored.releaseTag || undefined,
    build: desktopStored.build ?? 5,
    channel: desktopStored.channel || 'stable',
    packageId: 'com.wesal.desktop',
    available: desktopResolved.available,
    downloadUrl: desktopResolved.url,
    installerUrl: desktopResolved.url,
    fileSizeBytes: desktopResolved.available ? liveRelease?.exeSizeBytes || desktopStored.fileSizeBytes || undefined : undefined,
    releaseNotes:
      'WESAL Desktop — Unified Merchant + KDS + Operations Admin + SysAdmin console with multilingual installer & light/dark mode',
  };

  return {
    ...base,
    releasesPageUrl: liveRelease?.releaseUrl || DEFAULT_RELEASES_PAGE_URL,
    latestTag: liveRelease?.tagName || custAndStored.releaseTag || undefined,
    releaseName: liveRelease?.releaseName || undefined,
    publishedAt: liveRelease?.publishedAt || undefined,
    updatedAt: liveRelease?.assetUpdatedAt || liveRelease?.publishedAt || undefined,
    liveFetched: Boolean(liveRelease),
    sha256SumsUrl: extractSafeHttpUrl(liveRelease?.sha256SumsUrl) || undefined,
    webBundleUrl: extractSafeHttpUrl(liveRelease?.webBundleUrl) || undefined,
    webBundleSizeBytes: liveRelease?.webBundleSizeBytes || undefined,
    autoUpdatedFromRepo: OFFICIAL_GITHUB_REPO,
    customerAndroid,
    customerIos,
    driverAndroid,
    driverIos,
    mobileAndroid: customerAndroid,
    mobileIos: customerIos,
    desktopWindows,
    webPortal: base.webPortal || { version: '2.4.0', releaseNotes: 'WESAL Customer & Corporate Public Web Storefront' },
    centralApi: base.centralApi || { version: '2.4.0', schema: 'v2.4-wesal' },
  };
}

let cachedRelease: { fetchedAt: number; data: LiveGithubReleaseMeta | null } | null = null;
const CACHE_TTL_MS = 15 * 1000;

export async function getLatestGithubReleaseMeta(options?: { forceRefresh?: boolean }): Promise<LiveGithubReleaseMeta | null> {
  const now = Date.now();
  if (!options?.forceRefresh && cachedRelease && now - cachedRelease.fetchedAt < CACHE_TTL_MS) {
    return cachedRelease.data;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(`https://api.github.com/repos/${OFFICIAL_GITHUB_REPO}/releases?per_page=8`, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'WESAL-Server/2.4',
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
      assets.find((a) => a.name === DEFAULT_CUSTOMER_APK_ASSET_NAME || a.name === 'MAWASIL-Customer.apk') ??
      assets.find((a) => /customer.*\.apk$/i.test(String(a.name || ''))) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.apk') && !/driver/i.test(String(a.name || '')));
    const custAab =
      assets.find((a) => a.name === DEFAULT_CUSTOMER_AAB_ASSET_NAME || a.name === 'MAWASIL-Customer.aab') ??
      assets.find((a) => /customer.*\.aab$/i.test(String(a.name || '')));
    const custIpa =
      assets.find((a) => a.name === DEFAULT_CUSTOMER_IOS_ASSET_NAME || a.name === 'MAWASIL-Customer-iOS.ipa') ??
      assets.find((a) => /customer.*\.ipa$/i.test(String(a.name || ''))) ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.ipa') && !/driver/i.test(String(a.name || '')));
    const drvApk =
      assets.find((a) => a.name === DEFAULT_DRIVER_APK_ASSET_NAME || a.name === 'MAWASIL-Driver.apk') ??
      assets.find((a) => /driver.*\.apk$/i.test(String(a.name || '')));
    const drvAab =
      assets.find((a) => a.name === DEFAULT_DRIVER_AAB_ASSET_NAME || a.name === 'MAWASIL-Driver.aab') ??
      assets.find((a) => /driver.*\.aab$/i.test(String(a.name || '')));
    const drvIpa =
      assets.find((a) => a.name === DEFAULT_DRIVER_IOS_ASSET_NAME || a.name === 'MAWASIL-Driver-iOS.ipa') ??
      assets.find((a) => /driver.*\.ipa$/i.test(String(a.name || '')));
    const exeAsset =
      assets.find((a) => a.name === DEFAULT_EXE_ASSET_NAME || a.name === 'MAWASIL-Desktop-Setup.exe') ??
      assets.find((a) => String(a.name || '').toLowerCase().endsWith('.exe'));
    const sha256Asset = assets.find(
      (a) => String(a.name || '').toUpperCase() === DEFAULT_SHA256SUMS_ASSET_NAME.toUpperCase(),
    );
    const webBundleAsset = assets.find((a) => a.name === DEFAULT_WEB_BUNDLE_ASSET_NAME);

    const latestAssetUpdatedAt = assets
      .map((a) => (typeof a.updated_at === 'string' ? a.updated_at : ''))
      .filter(Boolean)
      .sort()
      .pop();

    const meta: LiveGithubReleaseMeta = {
      tagName: newestWithAssets.tag_name,
      releaseName: newestWithAssets.name || newestWithAssets.tag_name,
      publishedAt: newestWithAssets.published_at,
      assetUpdatedAt: latestAssetUpdatedAt || newestWithAssets.published_at,
      releaseUrl: newestWithAssets.html_url || DEFAULT_RELEASES_PAGE_URL,
      customerApkUrl: extractSafeHttpUrl(custApk?.browser_download_url),
      customerApkSizeBytes: typeof custApk?.size === 'number' ? custApk.size : undefined,
      customerApkAvailable: Boolean(custApk && extractSafeHttpUrl(custApk.browser_download_url)),
      customerAabUrl: extractSafeHttpUrl(custAab?.browser_download_url) || undefined,
      customerAabSizeBytes: typeof custAab?.size === 'number' ? custAab.size : undefined,
      customerIpaUrl: extractSafeHttpUrl(custIpa?.browser_download_url),
      customerIpaSizeBytes: typeof custIpa?.size === 'number' ? custIpa.size : undefined,
      customerIpaAvailable: Boolean(custIpa && extractSafeHttpUrl(custIpa.browser_download_url)),
      driverApkUrl: extractSafeHttpUrl(drvApk?.browser_download_url),
      driverApkSizeBytes: typeof drvApk?.size === 'number' ? drvApk.size : undefined,
      driverApkAvailable: Boolean(drvApk && extractSafeHttpUrl(drvApk.browser_download_url)),
      driverAabUrl: extractSafeHttpUrl(drvAab?.browser_download_url) || undefined,
      driverAabSizeBytes: typeof drvAab?.size === 'number' ? drvAab.size : undefined,
      driverIpaUrl: extractSafeHttpUrl(drvIpa?.browser_download_url),
      driverIpaSizeBytes: typeof drvIpa?.size === 'number' ? drvIpa.size : undefined,
      driverIpaAvailable: Boolean(drvIpa && extractSafeHttpUrl(drvIpa.browser_download_url)),
      exeAssetUrl: extractSafeHttpUrl(exeAsset?.browser_download_url),
      exeSizeBytes: typeof exeAsset?.size === 'number' ? exeAsset.size : undefined,
      exeAvailable: Boolean(exeAsset && extractSafeHttpUrl(exeAsset.browser_download_url)),
      sha256SumsUrl: extractSafeHttpUrl(sha256Asset?.browser_download_url) || undefined,
      webBundleUrl: extractSafeHttpUrl(webBundleAsset?.browser_download_url) || undefined,
      webBundleSizeBytes: typeof webBundleAsset?.size === 'number' ? webBundleAsset.size : undefined,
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
