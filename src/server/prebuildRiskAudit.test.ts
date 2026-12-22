import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const repoRoot = process.cwd();

test('Pre-Build Risk Audit: Desktop and root Vite configs use native Oxc minification without implicit esbuild', () => {
  const desktopVite = fs.readFileSync(
    path.join(repoRoot, 'apps/mawasil-desktop/renderer/vite.config.mts'),
    'utf8',
  );
  const rootVite = fs.readFileSync(path.join(repoRoot, 'vite.config.ts'), 'utf8');

  assert.match(desktopVite, /minify:\s*['"]oxc['"]/);
  assert.doesNotMatch(desktopVite, /minify:\s*['"]esbuild['"]/);
  assert.doesNotMatch(desktopVite, /\b__dirname\b/);

  assert.match(rootVite, /minify:\s*['"]oxc['"]/);
  assert.doesNotMatch(rootVite, /minify:\s*['"]esbuild['"]/);
});

test('Pre-Build Risk Audit: Android Gradle patch script generates res/raw/keep.xml and R8 release flags idempotently', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wesal-android-patch-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'android', 'app', 'src', 'main'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'android', 'gradle.properties'),
      'org.gradle.jvmargs=-Xmx2048m\nEX_DEV_CLIENT_NETWORK_INSPECTOR=true\n',
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'android', 'app', 'build.gradle'),
      'android {\n    defaultConfig {\n        applicationId "com.wesal.test"\n    }\n    buildTypes {\n        release {\n            minifyEnabled true\n        }\n    }\n}\n',
      'utf8',
    );

    const scriptPath = path.join(repoRoot, 'scripts/ci-patch-android-gradle.mjs');
    execFileSync(process.execPath, [scriptPath], { cwd: tmpDir, stdio: 'pipe' });
    execFileSync(process.execPath, [scriptPath], { cwd: tmpDir, stdio: 'pipe' });

    const keepXml = fs.readFileSync(
      path.join(tmpDir, 'android', 'app', 'src', 'main', 'res', 'raw', 'keep.xml'),
      'utf8',
    );
    assert.match(keepXml, /tools:keep="@raw\/\*.*@font\/\*.*@drawable\/node_modules_\*/);

    const gp = fs.readFileSync(path.join(tmpDir, 'android', 'gradle.properties'), 'utf8');
    assert.match(gp, /android\.enableShrinkResourcesInReleaseBuilds=true/);
    assert.match(gp, /android\.enableR8\.fullMode=true/);
    assert.match(gp, /EX_DEV_CLIENT_NETWORK_INSPECTOR=false/);

    const bg = fs.readFileSync(path.join(tmpDir, 'android', 'app', 'build.gradle'), 'utf8');
    assert.match(bg, /resourceConfigurations \+= \["ar", "en"\]/);
    assert.match(bg, /debugSymbolLevel = "NONE"/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Pre-Build Risk Audit: iOS Podfile patch script injects FMT_USE_CONSTEVAL=0 AFTER react_native_post_install', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wesal-ios-patch-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'ios', 'WESALTest.xcodeproj'), { recursive: true });
    fs.writeFileSync(
      path.join(tmpDir, 'ios', 'Podfile.properties.json'),
      JSON.stringify({ 'expo.jsEngine': 'hermes', EX_DEV_CLIENT_NETWORK_INSPECTOR: 'true' }),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'ios', 'Podfile'),
      [
        "target 'WESALTest' do",
        '  post_install do |installer|',
        '    react_native_post_install(',
        '      installer,',
        '      config[:reactNativePath],',
        '      :mac_catalyst_enabled => false,',
        '    )',
        '  end',
        'end',
        '',
      ].join('\n'),
      'utf8',
    );
    fs.writeFileSync(
      path.join(tmpDir, 'ios', 'WESALTest.xcodeproj', 'project.pbxproj'),
      'ProvisioningStyle = Automatic;\nCODE_SIGN_STYLE = Automatic;\nENABLE_USER_SCRIPT_SANDBOXING = YES;\n',
      'utf8',
    );

    const scriptPath = path.join(repoRoot, 'scripts/ci-patch-ios-podfile.mjs');
    execFileSync(process.execPath, [scriptPath], { cwd: tmpDir, stdio: 'pipe' });
    execFileSync(process.execPath, [scriptPath], { cwd: tmpDir, stdio: 'pipe' });

    const podfile = fs.readFileSync(path.join(tmpDir, 'ios', 'Podfile'), 'utf8');
    const rnIdx = podfile.indexOf('react_native_post_install(');
    const wesalIdx = podfile.indexOf('apply_wesal_ios_settings = lambda');
    assert.ok(rnIdx > 0 && wesalIdx > rnIdx, 'apply_wesal_ios_settings must run AFTER react_native_post_install');
    assert.match(podfile, /FMT_USE_CONSTEVAL=0/);
    assert.match(podfile, /DEAD_CODE_STRIPPING/);

    const pbx = fs.readFileSync(
      path.join(tmpDir, 'ios', 'WESALTest.xcodeproj', 'project.pbxproj'),
      'utf8',
    );
    assert.match(pbx, /ENABLE_USER_SCRIPT_SANDBOXING = NO;/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Pre-Build Risk Audit: Release workflow forbids continue-on-error and gates publish-release on all 6 jobs', () => {
  const wf = fs.readFileSync(path.join(repoRoot, '.github/workflows/mawasil-release.yml'), 'utf8');
  assert.doesNotMatch(wf, /continue-on-error:\s*true/i);
  assert.match(wf, /needs\.build-customer-ios\.result == 'success'/);
  assert.match(wf, /needs\.build-driver-ios\.result == 'success'/);
  assert.match(wf, /needs\.build-customer-android\.result == 'success'/);
  assert.match(wf, /needs\.build-driver-android\.result == 'success'/);
  assert.match(wf, /needs\.build-windows-desktop\.result == 'success'/);
  assert.match(wf, /WESAL-Customer-iOS-Failure-Log/);
  assert.match(wf, /WESAL-Driver-iOS-Failure-Log/);
});
