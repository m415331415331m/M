import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CUSTOMER_APK_URL,
  DEFAULT_CUSTOMER_IOS_URL,
  DEFAULT_DESKTOP_EXE_URL,
  DEFAULT_DRIVER_APK_URL,
  DEFAULT_DRIVER_IOS_URL,
  DEFAULT_RELEASES_PAGE_URL,
  mergeAppVersionsWithRelease,
} from './githubReleases.ts';

test('mergeAppVersionsWithRelease populates direct GitHub download URLs for separated Customer & Driver Android/iOS + Desktop apps', () => {
  const merged = mergeAppVersionsWithRelease(
    {
      customerAndroid: { version: '2.2.0', packageId: 'com.mawasil.customer' },
      customerIos: { version: '2.2.0', bundleIdentifier: 'com.mawasil.customer' },
      driverAndroid: { version: '2.2.0', packageId: 'com.mawasil.driver' },
      driverIos: { version: '2.2.0', bundleIdentifier: 'com.mawasil.driver' },
      desktopWindows: { version: '2.2.0', packageId: 'com.mawasil.desktop' },
    },
    null,
  );

  assert.equal(merged.customerAndroid.downloadUrl, DEFAULT_CUSTOMER_APK_URL);
  assert.equal(merged.customerAndroid.apkUrl, DEFAULT_CUSTOMER_APK_URL);
  assert.equal(merged.customerIos.downloadUrl, DEFAULT_CUSTOMER_IOS_URL);
  assert.equal(merged.customerIos.ipaUrl, DEFAULT_CUSTOMER_IOS_URL);
  assert.equal(merged.driverAndroid.downloadUrl, DEFAULT_DRIVER_APK_URL);
  assert.equal(merged.driverAndroid.apkUrl, DEFAULT_DRIVER_APK_URL);
  assert.equal(merged.driverIos.downloadUrl, DEFAULT_DRIVER_IOS_URL);
  assert.equal(merged.driverIos.ipaUrl, DEFAULT_DRIVER_IOS_URL);
  assert.equal(merged.desktopWindows.downloadUrl, DEFAULT_DESKTOP_EXE_URL);
  assert.equal(merged.desktopWindows.installerUrl, DEFAULT_DESKTOP_EXE_URL);
  assert.equal(merged.releasesPageUrl, DEFAULT_RELEASES_PAGE_URL);
});

test('mergeAppVersionsWithRelease attaches live GitHub Release asset metadata and respects custom SysAdmin URLs', () => {
  const withLive = mergeAppVersionsWithRelease({}, {
    tagName: 'v2.2.0-12',
    publishedAt: '2026-12-17T00:00:00Z',
    releaseUrl: 'https://github.com/m415331415331m/M/releases/tag/v2.2.0-12',
    customerApkUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Customer.apk',
    customerApkSizeBytes: 68400000,
    customerIpaUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Customer-iOS.ipa',
    customerIpaSizeBytes: 51200000,
    driverApkUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Driver.apk',
    driverApkSizeBytes: 65900000,
    driverIpaUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Driver-iOS.ipa',
    driverIpaSizeBytes: 49800000,
    exeAssetUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Desktop-Setup.exe',
    exeSizeBytes: 88323603,
  });

  assert.equal(withLive.latestTag, 'v2.2.0-12');
  assert.equal(withLive.customerAndroid.fileSizeBytes, 68400000);
  assert.equal(withLive.customerIos.fileSizeBytes, 51200000);
  assert.equal(withLive.driverAndroid.fileSizeBytes, 65900000);
  assert.equal(withLive.driverIos.fileSizeBytes, 49800000);
  assert.equal(withLive.desktopWindows.fileSizeBytes, 88323603);
  assert.equal(
    withLive.customerAndroid.downloadUrl,
    'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Customer.apk',
  );
  assert.equal(
    withLive.driverIos.downloadUrl,
    'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Driver-iOS.ipa',
  );

  const withOverride = mergeAppVersionsWithRelease(
    {
      customerAndroid: { version: '2.3.0', downloadUrl: 'https://cdn.example.com/custom-customer.apk' },
    },
    {
      tagName: 'v2.2.0-12',
      customerApkUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-12/MAWASIL-Customer.apk',
    },
  );
  assert.equal(withOverride.customerAndroid.downloadUrl, 'https://cdn.example.com/custom-customer.apk');
  assert.equal(withOverride.driverAndroid.downloadUrl, DEFAULT_DRIVER_APK_URL);
  assert.equal(withOverride.customerIos.downloadUrl, DEFAULT_CUSTOMER_IOS_URL);
  assert.equal(withOverride.desktopWindows.downloadUrl, DEFAULT_DESKTOP_EXE_URL);

  const autoUpgraded = mergeAppVersionsWithRelease(
    {
      customerAndroid: {
        version: '2.0.0',
        downloadUrl: 'https://github.com/m415331415331m/M/releases/download/v2.0.0/MAWASIL-Customer.apk',
      },
      driverAndroid: {
        version: '2.0.0',
        downloadUrl: 'https://github.com/m415331415331m/M/releases/latest/download/MAWASIL-Driver.apk',
      },
      desktopWindows: {
        version: '2.0.0',
        downloadUrl: 'https://github.com/m415331415331m/M/releases/latest/download/MAWASIL-Desktop-Setup.exe',
      },
    },
    {
      tagName: 'v2.2.0-15',
      customerApkUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Customer.apk',
      customerIpaUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Customer-iOS.ipa',
      driverApkUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Driver.apk',
      driverIpaUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Driver-iOS.ipa',
      exeAssetUrl: 'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Desktop-Setup.exe',
    },
  );
  assert.equal(
    autoUpgraded.customerAndroid.downloadUrl,
    'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Customer.apk',
  );
  assert.equal(
    autoUpgraded.driverAndroid.downloadUrl,
    'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Driver.apk',
  );
  assert.equal(
    autoUpgraded.driverIos.downloadUrl,
    'https://github.com/m415331415331m/M/releases/download/v2.2.0-15/MAWASIL-Driver-iOS.ipa',
  );
  assert.equal(autoUpgraded.customerAndroid.version, '2.2.0');
  assert.equal(autoUpgraded.driverAndroid.version, '2.2.0');
  assert.equal(autoUpgraded.latestTag, 'v2.2.0-15');
});
