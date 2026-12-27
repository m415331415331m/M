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
  assert.match(wf, /WESAL-Customer-iOS-DEV-Diagnostics/);
  assert.match(wf, /WESAL-Driver-iOS-DEV-Diagnostics/);
});

test('Pre-Build Risk Audit: Release workflow enforces strict production vs development signing & artifact naming', () => {
  const wf = fs.readFileSync(path.join(repoRoot, '.github/workflows/mawasil-release.yml'), 'utf8');
  assert.match(wf, /WESAL_BUILD_PROFILE/);
  assert.match(wf, /production/i);
  assert.match(wf, /DEV-DEBUG/);
  assert.match(wf, /DEV-UNSIGNED/);
  assert.match(wf, /jarsigner\s+-verify/);
  assert.match(wf, /jar verified\\\./);
  assert.match(wf, /bundletool validate --bundle=WESAL-Customer\.aab/);
  assert.match(wf, /bundletool validate --bundle=WESAL-Driver\.aab/);
  assert.match(wf, /apksigner["']?\s+verify/);
  assert.match(wf, /ci-verify-android-fonts\.mjs/);
  // Fast-fail pre-build secrets gates on all 4 mobile jobs
  assert.equal((wf.match(/Pre-build (?:Apple )?signing secrets gate/g) || []).length, 4);
  // Serialized driver iOS after customer iOS to avoid concurrent macOS runner cancellation
  assert.match(wf, /needs:\s*\[verify-core-and-web,\s*build-customer-ios\]/);
});

test('Pre-Build Risk Audit: Release workflow forbids env.* in job-level if, validates needs/outputs/DAG, and restricts PR permissions', () => {
  const wf = fs.readFileSync(path.join(repoRoot, '.github/workflows/mawasil-release.yml'), 'utf8');
  const lines = wf.split(/\r?\n/);

  // Top-level permissions must be read-only (PR least privilege)
  assert.match(wf, /^permissions:\s*\n\s+contents:\s*read\b/m);
  // Only publish-release may request contents: write
  const writePermMatches = wf.match(/contents:\s*write/g) || [];
  assert.equal(writePermMatches.length, 1, 'Only publish-release should have contents: write');

  // Parse jobs block (indentation 2 = job ID, indentation 4 = job keys, indentation 6 = outputs/steps)
  let inJobs = false;
  let currentJob = '';
  let inOutputs = false;
  let inSteps = false;
  const jobs = new Map<
    string,
    {
      needs: string[];
      ifExpr: string;
      outputs: Map<string, string>;
      stepIds: Set<string>;
      stepEnvs: string[];
      hasContentsWrite: boolean;
    }
  >();

  for (const line of lines) {
    if (/^jobs:\s*$/.test(line)) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    if (/^\S/.test(line)) break;

    const jobMatch = line.match(/^  ([A-Za-z0-9_-]+):\s*$/);
    if (jobMatch) {
      currentJob = jobMatch[1];
      assert.equal(jobs.has(currentJob), false, `Duplicate job ID: ${currentJob}`);
      jobs.set(currentJob, {
        needs: [],
        ifExpr: '',
        outputs: new Map(),
        stepIds: new Set(),
        stepEnvs: [],
        hasContentsWrite: false,
      });
      inOutputs = false;
      inSteps = false;
      continue;
    }
    if (!currentJob) continue;
    const job = jobs.get(currentJob)!;

    if (/^    outputs:\s*$/.test(line)) {
      inOutputs = true;
      inSteps = false;
      continue;
    }
    if (/^    steps:\s*$/.test(line)) {
      inSteps = true;
      inOutputs = false;
      continue;
    }
    if (/^    [A-Za-z0-9_-]+:/.test(line)) {
      inOutputs = false;
      inSteps = false;
    }

    const needsInline = line.match(/^    needs:\s*\[([^\]]+)\]/);
    const needsSingle = line.match(/^    needs:\s*([A-Za-z0-9_-]+)\s*$/);
    if (needsInline) {
      job.needs = needsInline[1].split(',').map((s) => s.trim()).filter(Boolean);
    } else if (needsSingle) {
      job.needs = [needsSingle[1].trim()];
    }

    const jobIf = line.match(/^    if:\s*(.+)$/);
    if (jobIf) {
      job.ifExpr = jobIf[1].trim();
      assert.doesNotMatch(job.ifExpr, /\benv\./, `Job "${currentJob}" must NOT reference env.* in job-level if:`);
      assert.doesNotMatch(job.ifExpr, /\bsecrets\./, `Job "${currentJob}" must NOT reference secrets.* in job-level if:`);
      assert.doesNotMatch(job.ifExpr, /\bsteps\./, `Job "${currentJob}" must NOT reference steps.* in job-level if:`);
    }

    if (/^\s{6}contents:\s*write\b/.test(line)) {
      job.hasContentsWrite = true;
    }

    if (inOutputs) {
      const outMatch = line.match(/^      ([A-Za-z0-9_-]+):\s*(.+)$/);
      if (outMatch) job.outputs.set(outMatch[1], outMatch[2].trim());
    }
    if (inSteps) {
      const idMatch = line.match(/^        id:\s*([A-Za-z0-9_-]+)\s*$/);
      if (idMatch) job.stepIds.add(idMatch[1]);
      if (line.includes('needs.')) job.stepEnvs.push(line.trim());
    }
  }

  // Validate needs existence, outputs mapping, step ID refs, permissions & DAG cycles
  for (const [id, job] of jobs.entries()) {
    if (job.hasContentsWrite) {
      assert.equal(id, 'publish-release', `Unexpected contents: write on job ${id}`);
    }
    for (const dep of job.needs) {
      assert.ok(jobs.has(dep), `Job "${id}" depends on unknown job "${dep}"`);
    }
    for (const [outName, outExpr] of job.outputs.entries()) {
      const stepRef = outExpr.match(/steps\.([A-Za-z0-9_-]+)\.outputs\.([A-Za-z0-9_-]+)/);
      if (stepRef) {
        assert.ok(
          job.stepIds.has(stepRef[1]),
          `Job "${id}" output "${outName}" references missing step id "${stepRef[1]}"`,
        );
      }
    }
    const allNeedsRefs = [job.ifExpr, ...job.stepEnvs].join('\n');
    const outRefRx = /needs\.([A-Za-z0-9_-]+)\.outputs\.([A-Za-z0-9_-]+)/g;
    let m;
    while ((m = outRefRx.exec(allNeedsRefs)) !== null) {
      const [, targetJob, targetOutput] = m;
      assert.ok(job.needs.includes(targetJob), `Job "${id}" references needs.${targetJob} without declaring it in needs:`);
      assert.ok(
        jobs.get(targetJob)?.outputs.has(targetOutput),
        `Job "${id}" references missing output "${targetOutput}" on job "${targetJob}"`,
      );
    }
  }

  // Cycle detection (DFS)
  const state = new Map<string, number>();
  function visit(id: string) {
    const s = state.get(id) ?? 0;
    if (s === 1) throw new Error(`Circular dependency detected involving job "${id}"`);
    if (s === 2) return;
    state.set(id, 1);
    for (const dep of jobs.get(id)?.needs ?? []) visit(dep);
    state.set(id, 2);
  }
  for (const id of jobs.keys()) visit(id);

  const pubIf = jobs.get('publish-release')?.ifExpr ?? '';
  assert.match(pubIf, /needs\.verify-core-and-web\.outputs\.build_profile == 'production'/);
  assert.match(pubIf, /github\.event_name != 'pull_request'/);
});

function buildMinimalValidTtf(familyName: string, totalSizeBytes = 12288): Buffer {
  // Build a minimal SFNT TrueType font containing `name` and `glyf` tables
  const buf = Buffer.alloc(totalSizeBytes, 0);
  buf.writeUInt32BE(0x00010000, 0); // TrueType magic
  buf.writeUInt16BE(2, 4); // 2 tables: name + glyf
  // Table record 0: name
  buf.write('name', 12, 'ascii');
  buf.writeUInt32BE(64, 12 + 8);
  buf.writeUInt32BE(512, 12 + 12);
  // Table record 1: glyf
  buf.write('glyf', 28, 'ascii');
  buf.writeUInt32BE(600, 28 + 8);
  buf.writeUInt32BE(128, 28 + 12);

  // `name` table at offset 64
  const strBuf = Buffer.from(familyName, 'latin1');
  buf.writeUInt16BE(0, 64); // format
  buf.writeUInt16BE(1, 64 + 2); // count = 1
  buf.writeUInt16BE(18, 64 + 4); // storage offset = 6 + 12
  // NameRecord 0: platform 1 (Mac Roman), encoding 0, lang 0, nameId 1 (Family)
  buf.writeUInt16BE(1, 64 + 6);
  buf.writeUInt16BE(0, 64 + 8);
  buf.writeUInt16BE(0, 64 + 10);
  buf.writeUInt16BE(1, 64 + 12);
  buf.writeUInt16BE(strBuf.length, 64 + 14);
  buf.writeUInt16BE(0, 64 + 16);
  strBuf.copy(buf, 64 + 18);
  return buf;
}

function buildStoredZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localChunks: Buffer[] = [];
  const cdChunks: Buffer[] = [];
  let offset = 0;

  for (const e of entries) {
    const nameBuf = Buffer.from(e.name, 'utf8');
    const lh = Buffer.alloc(30 + nameBuf.length);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 8); // STORED
    lh.writeUInt32LE(e.data.length, 18);
    lh.writeUInt32LE(e.data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(lh, 30);

    const cd = Buffer.alloc(46 + nameBuf.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 10); // STORED
    cd.writeUInt32LE(e.data.length, 20);
    cd.writeUInt32LE(e.data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    nameBuf.copy(cd, 46);

    localChunks.push(lh, e.data);
    cdChunks.push(cd);
    offset += lh.length + e.data.length;
  }

  const cdBuf = Buffer.concat(cdChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, cdBuf, eocd]);
}

test('Pre-Build Risk Audit: ci-verify-android-fonts detects valid Ionicons SFNT inside AAPT2-obfuscated path res/oI.ttf and rejects corrupted fonts', async () => {
  const {
    parseSfntFontMetadata,
    parseAapt2ResourcePathMap,
    verifyAndroidArchiveFonts,
  } = await import('../../scripts/ci-verify-android-fonts.mjs');

  const ioniconsTtf = buildMinimalValidTtf('Ionicons', 14000);
  const meta = parseSfntFontMetadata(ioniconsTtf);
  assert.equal(meta.valid, true);
  assert.equal(meta.hasGlyphTable, true);
  assert.equal(meta.fontFamily, 'Ionicons');

  const aapt2Map = parseAapt2ResourcePathMap(
    'resource 0x7f0e0004 raw/node_modules_expovectoricons_build_vendor_reactnativevectoricons_fonts_ionicons\n  () (file) res/oI.ttf type=RAW\n',
  );
  assert.equal(
    aapt2Map.get('res/oI.ttf'),
    'raw/node_modules_expovectoricons_build_vendor_reactnativevectoricons_fonts_ionicons',
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wesal-font-apk-'));
  try {
    const validApkPath = path.join(tmpDir, 'valid-obfuscated.apk');
    fs.writeFileSync(validApkPath, buildStoredZip([{ name: 'res/oI.ttf', data: ioniconsTtf }]));
    const passRes = verifyAndroidArchiveFonts({ archivePath: validApkPath, requiredFamilies: ['Ionicons'] });
    assert.equal(passRes.ok, true);
    assert.equal(passRes.verifiedFonts[0].archivePath, 'res/oI.ttf');
    assert.equal(passRes.verifiedFonts[0].fontFamily, 'Ionicons');

    const corruptApkPath = path.join(tmpDir, 'corrupt.apk');
    fs.writeFileSync(corruptApkPath, buildStoredZip([{ name: 'res/oI.ttf', data: Buffer.from('not-a-ttf-binary') }]));
    const failRes = verifyAndroidArchiveFonts({ archivePath: corruptApkPath, requiredFamilies: ['Ionicons'] });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.corruptedFonts.length, 1);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Pre-Build Risk Audit: test:ci covers mobile liveCatalogSync tests and apps avoid .ts relative import extensions', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  assert.match(String(pkg.scripts?.['test:ci'] || ''), /apps\/mawasil-customer\/src\/services\/liveCatalogSync\.test\.ts/);

  const walk = (dir: string, out: string[] = []): string[] => {
    if (!fs.existsSync(dir)) return out;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', 'dist-ci', 'dist-renderer', 'dist-electron', '.expo', 'android', 'ios', 'release'].includes(entry.name)) {
        continue;
      }
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, out);
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
    return out;
  };

  const tsExtRx = /\b(?:import|export)\s+(?:type\s+)?(?:[^'";]+\s+from\s+)?['"]\.\.?\/[^'"]+\.tsx?['"]/;
  const appFiles = walk(path.join(repoRoot, 'apps'));
  assert.ok(appFiles.length > 0, 'Expected app TypeScript files');
  for (const file of appFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, tsExtRx, `Disallowed .ts/.tsx relative import extension in ${path.relative(repoRoot, file)}`);
  }
});

test('Pre-Build Risk Audit: Web, Customer, Driver, and Desktop enforce scoped cache eviction, WS 4001 exit, timeout, and preview URL rejection', () => {
  const custClient = fs.readFileSync(path.join(repoRoot, 'apps/mawasil-customer/src/api/client.ts'), 'utf8');
  const drvClient = fs.readFileSync(path.join(repoRoot, 'apps/mawasil-driver/src/api/client.ts'), 'utf8');
  const webClient = fs.readFileSync(path.join(repoRoot, 'src/lib/apiClient.ts'), 'utf8');
  const desktopMain = fs.readFileSync(path.join(repoRoot, 'apps/mawasil-desktop/src/main.ts'), 'utf8');
  const desktopApp = fs.readFileSync(path.join(repoRoot, 'apps/mawasil-desktop/renderer/src/App.tsx'), 'utf8');

  assert.match(custClient, /key\.includes\(`:\$\{prefix\}`\)/);
  assert.match(drvClient, /key\.includes\(`:\$\{prefix\}`\)/);
  assert.match(custClient, /if \(inFlightGets\.get\(scopedKey\) === bg\)/);
  assert.match(drvClient, /if \(inFlightGets\.get\(scopedKey\) === bg\)/);
  assert.match(drvClient, /if \(options\.swr !== false\)/);
  assert.match(webClient, /if \(inFlightGets\.get\(path\) === promise\)/);
  assert.match(webClient, /ev\?\.code === 4001/);
  assert.match(webClient, /parsed\.event === 'session:revoked'/);
  assert.match(desktopMain, /ais-\(\?:pre\|dev\)-/);
  assert.match(desktopApp, /new AbortController\(\)/);
  assert.match(desktopApp, /ev\?\.code === 4001/);
});

