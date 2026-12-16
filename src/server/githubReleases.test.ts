import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DESKTOP_EXE_URL,
  DEFAULT_MOBILE_APK_URL,
  DEFAULT_RELEASES_PAGE_URL,
  mergeAppVersionsWithRelease,
} from './githubReleases.ts';

test('mergeAppVersionsWithRelease populates direct GitHub download URLs when DB fields are empty', () => {
  const merged = mergeAppVersionsWithRelease(
    {
      mobileAndroid: { version: '2.1.0', packageId: 'com.mawasil.app' },
      desktopWindows: { version: '2.1.0', packageId: 'com.mawasil.desktop' },
    },
    null,
  );

  assert.equal(merged.mobileAndroid.downloadUrl, DEFAULT_MOBILE_APK_URL);
  assert.equal(merged.mobileAndroid.apkUrl, DEFAULT_MOBILE_APK_URL);
  assert.equal(merged.desktopWindows.downloadUrl, DEFAULT_DESKTOP_EXE_URL);
  assert.equal(merged.desktopWindows.installerUrl, DEFAULT_DESKTOP_EXE_URL);
  assert.equal(merged.releasesPageUrl, DEFAULT_RELEASES_PAGE_URL);
});

test('mergeAppVersionsWithRelease attaches live GitHub Release asset metadata and respects custom SysAdmin URLs', () => {
  const withLive = mergeAppVersionsWithRelease({}, {
    tagName: 'v2.1.0-7',
    publishedAt: '2026-12-16T00:00:00Z',
    releaseUrl: 'https://github.com/m415331415331m/M/releases/tag/v2.1.0-7',
    apkAssetUrl: 'https://github.com/m415331415331m/M/releases/download/v2.1.0-7/MAWASIL-Mobile.apk',
    apkSizeBytes: 71477901,
    exeAssetUrl: 'https://github.com/m415331415331m/M/releases/download/v2.1.0-7/MAWASIL-Desktop-Setup.exe',
    exeSizeBytes: 88323603,
  });

  assert.equal(withLive.latestTag, 'v2.1.0-7');
  assert.equal(withLive.mobileAndroid.fileSizeBytes, 71477901);
  assert.equal(withLive.desktopWindows.fileSizeBytes, 88323603);
  assert.equal(
    withLive.mobileAndroid.downloadUrl,
    'https://github.com/m415331415331m/M/releases/download/v2.1.0-7/MAWASIL-Mobile.apk',
  );

  const withOverride = mergeAppVersionsWithRelease(
    {
      mobileAndroid: { version: '2.2.0', downloadUrl: 'https://cdn.example.com/custom.apk' },
    },
    {
      tagName: 'v2.1.0-7',
      apkAssetUrl: 'https://github.com/m415331415331m/M/releases/download/v2.1.0-7/MAWASIL-Mobile.apk',
    },
  );
  assert.equal(withOverride.mobileAndroid.downloadUrl, 'https://cdn.example.com/custom.apk');
  assert.equal(withOverride.desktopWindows.downloadUrl, DEFAULT_DESKTOP_EXE_URL);
});
