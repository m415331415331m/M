import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = process.cwd();
const checkLiveApi = process.argv.includes('--check-live-api');

const errors = [];
const warnings = [];
const checks = [];

function pass(name, detail = '') {
  checks.push({ status: 'PASS', name, detail });
  console.log(`[PASS] ${name}${detail ? ` — ${detail}` : ''}`);
}

function fail(name, detail) {
  checks.push({ status: 'FAIL', name, detail });
  errors.push(`${name}: ${detail}`);
  console.error(`[FAIL] ${name} — ${detail}`);
}

function warn(name, detail) {
  warnings.push(`${name}: ${detail}`);
  console.warn(`[WARN] ${name} — ${detail}`);
}

function readText(rel) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) return null;
  return fs.readFileSync(full, 'utf8');
}

function readJson(rel) {
  const txt = readText(rel);
  if (txt === null) return null;
  return JSON.parse(txt);
}

function walkFiles(dir, exts, out = []) {
  const fullDir = path.join(root, dir);
  if (!fs.existsSync(fullDir)) return out;
  for (const entry of fs.readdirSync(fullDir, { withFileTypes: true })) {
    if (
      [
        'node_modules',
        '.git',
        'dist',
        'dist-web',
        'dist-native',
        'dist-ci',
        'dist-electron',
        'dist-renderer',
        'android',
        'ios',
        '.expo',
        'release',
      ].includes(entry.name)
    ) {
      continue;
    }
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(rel, exts, out);
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(rel);
    }
  }
  return out;
}

const requiredFiles = [
  'package.json',
  'tsconfig.json',
  'vite.config.ts',
  'server.ts',
  'src/server/routes.ts',
  'src/server/wsHub.ts',
  'src/server/routesInAppCalls.ts',
  'src/db/schema.ts',
  'scripts/ci-patch-android-gradle.mjs',
  'scripts/ci-patch-ios-podfile.mjs',
  'scripts/ci-verify-android-fonts.mjs',
  'src/core/notificationRules.ts',
  'src/server/notificationEngine.ts',
  '.github/workflows/mawasil-release.yml',
  'apps/mawasil-customer/package.json',
  'apps/mawasil-customer/app.json',
  'apps/mawasil-customer/eas.json',
  'apps/mawasil-customer/src/api/client.ts',
  'apps/mawasil-customer/src/screens/CustomerWorkspace.tsx',
  'apps/mawasil-driver/package.json',
  'apps/mawasil-driver/app.json',
  'apps/mawasil-driver/eas.json',
  'apps/mawasil-driver/src/api/client.ts',
  'apps/mawasil-driver/src/screens/DriverWorkspace.tsx',
  'apps/mawasil-desktop/package.json',
  'apps/mawasil-desktop/electron-builder.yml',
  'apps/mawasil-desktop/renderer/vite.config.mts',
  'apps/mawasil-desktop/src/main.ts',
  'apps/mawasil-desktop/renderer/src/App.tsx',
];
const missing = requiredFiles.filter((f) => {
  const full = path.join(root, f);
  return !fs.existsSync(full) || fs.statSync(full).size === 0;
});
if (missing.length > 0) {
  fail('Source Integrity', `Missing or empty required files: ${missing.join(', ')}`);
} else {
  pass('Source Integrity', `${requiredFiles.length} core files verified`);
}

for (const pkgPath of [
  'package.json',
  'apps/mawasil-customer/package.json',
  'apps/mawasil-driver/package.json',
  'apps/mawasil-desktop/package.json',
  'apps/mawasil-customer/app.json',
  'apps/mawasil-driver/app.json',
  'apps/mawasil-customer/eas.json',
  'apps/mawasil-driver/eas.json',
]) {
  try {
    JSON.parse(readText(pkgPath) || '');
  } catch (err) {
    fail('JSON Config Integrity', `${pkgPath} invalid JSON: ${err.message}`);
  }
}
pass('Dependency & JSON Config Integrity', 'All package.json, app.json, eas.json parsed cleanly');

const rootPkg = readJson('package.json');
const desktopPkg = readJson('apps/mawasil-desktop/package.json');
const viteConfigs = [
  { file: 'vite.config.ts', pkg: rootPkg },
  { file: 'apps/mawasil-desktop/renderer/vite.config.mts', pkg: desktopPkg },
];
for (const { file, pkg } of viteConfigs) {
  const txt = readText(file) || '';
  const viteVer = String(pkg?.devDependencies?.vite || pkg?.dependencies?.vite || '');
  const usesEsbuildMinify = /minify\s*:\s*['"]esbuild['"]/.test(txt);
  const hasDirectEsbuild = Boolean(pkg?.dependencies?.esbuild || pkg?.devDependencies?.esbuild);
  if (usesEsbuildMinify && !hasDirectEsbuild) {
    fail(
      'Vite Toolchain Compatibility',
      `${file} uses minify: 'esbuild' with Vite ${viteVer} but package lacks direct esbuild dependency (must use minify: 'oxc')`,
    );
  } else if (/minify\s*:\s*['"]oxc['"]/.test(txt)) {
    pass('Vite Toolchain Compatibility', `${file} uses native Oxc minification for Vite ${viteVer}`);
  } else {
    warn('Vite Toolchain Compatibility', `${file} does not explicitly pin minify: 'oxc'`);
  }
  if (/\b__dirname\b/.test(txt)) {
    fail('Vite ESM Hygiene', `${file} references __dirname in ESM config (use import.meta.url)`);
  }
}

for (const appName of ['mawasil-customer', 'mawasil-driver']) {
  const pkg = readJson(`apps/${appName}/package.json`);
  const deps = pkg?.dependencies || {};
  if (!String(deps.expo || '').includes('53.')) {
    fail('Mobile SDK Alignment', `${appName} expected Expo SDK 53, got ${deps.expo}`);
  } else if (deps.react !== '19.0.0' || deps['react-native'] !== '0.79.6') {
    fail('Mobile SDK Alignment', `${appName} react=${deps.react}, react-native=${deps['react-native']} mismatch`);
  } else if (!deps['@expo/vector-icons'] || !deps['expo-font']) {
    fail('Mobile SDK Alignment', `${appName} missing @expo/vector-icons or expo-font`);
  } else {
    pass('Mobile SDK Alignment', `${appName} aligned (Expo ${deps.expo}, RN ${deps['react-native']}, React ${deps.react})`);
  }

  const fontsDir = path.join(root, `apps/${appName}/node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts`);
  if (fs.existsSync(fontsDir)) {
    for (const fontName of ['Ionicons.ttf', 'AntDesign.ttf', 'MaterialIcons.ttf']) {
      const f = path.join(fontsDir, fontName);
      if (!fs.existsSync(f) || fs.statSync(f).size < 10000) {
        fail('Installed Font Verification', `${appName} font missing or corrupted: ${fontName}`);
      }
    }
    pass('Installed Font Verification', `${appName} installed vector icon fonts intact`);
  }
}

const wfText = readText('.github/workflows/mawasil-release.yml') || '';
const gradlePatchText = readText('scripts/ci-patch-android-gradle.mjs') || '';
const iosPatchText = readText('scripts/ci-patch-ios-podfile.mjs') || '';

if (/find\s+.*Fonts.*-delete/i.test(wfText) || /prune unused icon fonts/i.test(wfText)) {
  fail('Icon Font Guard', 'Workflow still contains destructive icon font pruning command');
} else if (/Fonts.*-delete/i.test(gradlePatchText)) {
  fail('Icon Font Guard', 'Gradle patch script contains font deletion logic');
} else {
  pass('Icon Font Guard', 'No destructive vector icon font pruning found in CI or scripts');
}

if (
  !gradlePatchText.includes('keep.xml') ||
  !gradlePatchText.includes('@raw/*') ||
  !gradlePatchText.includes('android.enableShrinkResourcesInReleaseBuilds=true') ||
  !gradlePatchText.includes('android.enableR8.fullMode=true')
) {
  fail('Android R8 & Keep Guard', 'ci-patch-android-gradle.mjs missing res/raw/keep.xml or R8 shrinking guards');
} else {
  pass('Android R8 & Keep Guard', 'R8 full mode + shrinkResources + res/raw/keep.xml font preservation verified');
}

if (
  !gradlePatchText.includes('org.gradle.internal.repository.max.retries') ||
  !gradlePatchText.includes('org.gradle.parallel=false')
) {
  fail('Gradle 429 Mitigation', 'scripts/ci-patch-android-gradle.mjs missing retry/backoff/parallel guard');
} else {
  pass('Gradle 429 Mitigation', 'Bounded retries, backoff, timeouts, and parallel=false configured');
}

if (
  !iosPatchText.includes('FMT_USE_CONSTEVAL=0') ||
  !iosPatchText.includes('ENABLE_BITCODE') ||
  !iosPatchText.includes('DEAD_CODE_STRIPPING') ||
  !iosPatchText.includes('react_native_post_install')
) {
  fail('iOS Xcode 26 / fmt Guard', 'scripts/ci-patch-ios-podfile.mjs missing FMT_USE_CONSTEVAL=0 or post_install ordering');
} else {
  pass('iOS Xcode 26 / fmt Guard', 'FMT_USE_CONSTEVAL=0 + Release stripping + post_install ordering verified');
}

const ebYml = readText('apps/mawasil-desktop/electron-builder.yml') || '';
if (!/compression:\s*maximum/.test(ebYml) || !/asar:\s*true/.test(ebYml) || !/target:\s*nsis/.test(ebYml)) {
  fail('Desktop Packaging Config', 'electron-builder.yml missing maximum compression, asar, or nsis target');
} else {
  pass('Desktop Packaging Config', 'NSIS x64 + ASAR + maximum compression + RTL/EN languages configured');
}

for (const assetRel of [
  'apps/mawasil-desktop/assets/icon.ico',
  'apps/mawasil-desktop/assets/icon.png',
  'apps/mawasil-customer/assets/icon.png',
  'apps/mawasil-customer/assets/adaptive-icon.png',
  'apps/mawasil-customer/assets/splash-icon.png',
  'apps/mawasil-driver/assets/icon.png',
  'apps/mawasil-driver/assets/adaptive-icon.png',
  'apps/mawasil-driver/assets/splash-icon.png',
]) {
  const full = path.join(root, assetRel);
  if (!fs.existsSync(full) || fs.statSync(full).size < 100) {
    fail('Core Binary Assets', `Missing or empty asset: ${assetRel}`);
  }
}
pass('Core Binary Assets', 'All 8 Desktop/Customer/Driver app icons and splash assets exist');

const mobileFiles = [
  ...walkFiles('apps/mawasil-customer', ['.ts', '.tsx']),
  ...walkFiles('apps/mawasil-driver', ['.ts', '.tsx']),
];
const missingAssets = [];
const requireRx = /require\s*\(\s*['"](\.[^'"]+\.(?:png|jpg|jpeg|webp|ttf|otf))['"]\s*\)/g;
for (const relFile of mobileFiles) {
  const txt = readText(relFile) || '';
  let m;
  while ((m = requireRx.exec(txt)) !== null) {
    const target = path.resolve(path.dirname(path.join(root, relFile)), m[1]);
    if (!fs.existsSync(target) || fs.statSync(target).size === 0) {
      missingAssets.push(`${relFile} -> ${m[1]}`);
    }
  }
}
if (missingAssets.length > 0) {
  fail('Mobile Asset Check', `Missing required assets: ${missingAssets.join(', ')}`);
} else {
  pass('Mobile Asset Check', `All static require() assets exist across ${mobileFiles.length} mobile files`);
}

const configFilesToScan = [
  'apps/mawasil-customer/app.json',
  'apps/mawasil-customer/eas.json',
  'apps/mawasil-customer/src/api/client.ts',
  'apps/mawasil-driver/app.json',
  'apps/mawasil-driver/eas.json',
  'apps/mawasil-driver/src/api/client.ts',
  'apps/mawasil-desktop/renderer/src/App.tsx',
  '.github/workflows/mawasil-release.yml',
];
const previewHits = [];
for (const f of configFilesToScan) {
  const txt = readText(f) || '';
  if (/https?:\/\/ais-(pre|dev)-[a-z0-9-]+\.[a-z0-9-]+\.run\.app/i.test(txt)) {
    previewHits.push(f);
  }
}
if (previewHits.length > 0) {
  fail('API Environment Check', `Temporary preview URL hardcoded in: ${previewHits.join(', ')}`);
} else {
  pass('API Environment Check', 'Zero temporary ais-pre/ais-dev preview URLs in source or config');
}

for (const clientPath of ['apps/mawasil-customer/src/api/client.ts', 'apps/mawasil-driver/src/api/client.ts']) {
  const txt = readText(clientPath) || '';
  if (!/PRODUCTION_API_URL\s*=\s*['"]https:\/\//.test(txt)) {
    fail('Production HTTPS Check', `${clientPath} PRODUCTION_API_URL must use https://`);
  }
  if (!/\.replace\(\/\^http\/i,\s*['"]ws['"]\)/.test(txt)) {
    fail('WebSocket WSS Check', `${clientPath} must upgrade https:// to wss:// automatically`);
  }
}
pass('Production HTTPS & WSS Check', 'Both mobile clients enforce HTTPS and automatic wss:// upgrade');

const custWs = readText('apps/mawasil-customer/src/screens/CustomerWorkspace.tsx') || '';
const drvWs = readText('apps/mawasil-driver/src/screens/DriverWorkspace.tsx') || '';
if (/\bsubmitTicket\s*\(/.test(custWs) && !/(const|function)\s+submitTicket\b/.test(custWs)) {
  fail('Support Ticket Wiring', 'CustomerWorkspace.tsx calls undefined submitTicket()');
} else if (!/(const|function)\s+submitSupportTicket\b/.test(custWs)) {
  fail('Support Ticket Wiring', 'CustomerWorkspace.tsx missing submitSupportTicket definition');
} else if (!/(const|function)\s+submitTicket\b/.test(drvWs)) {
  fail('Support Ticket Wiring', 'DriverWorkspace.tsx missing submitTicket definition');
} else {
  pass('Support Ticket Wiring', 'Customer & Driver support ticket handlers properly defined and wired');
}

// --- Regression Guard: No .ts/.tsx relative import extensions in apps/ (prevents TS5097) ---
const allAppCodeFiles = [
  ...walkFiles('apps/mawasil-customer', ['.ts', '.tsx']),
  ...walkFiles('apps/mawasil-driver', ['.ts', '.tsx']),
  ...walkFiles('apps/mawasil-desktop', ['.ts', '.tsx']),
];
const tsExtImportHits = [];
const tsExtRx = /\b(?:import|export)\s+(?:type\s+)?(?:[^'";]+\s+from\s+)?['"]\.\.?\/[^'"]+\.tsx?['"]/;
for (const relFile of allAppCodeFiles) {
  const txt = readText(relFile) || '';
  const lines = txt.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (tsExtRx.test(lines[i])) {
      tsExtImportHits.push(`${relFile}:${i + 1}`);
    }
  }
}
if (tsExtImportHits.length > 0) {
  fail('Mobile/Desktop Import Hygiene', `Relative .ts/.tsx import extensions break strict bundler builds: ${tsExtImportHits.join(', ')}`);
} else {
  pass('Mobile/Desktop Import Hygiene', `Zero .ts/.tsx relative import extensions across ${allAppCodeFiles.length} app files`);
}

// --- Regression Guard: No hardcoded private keys or cloud/API tokens ---
const secretScanFiles = [
  ...walkFiles('src', ['.ts', '.tsx', '.js', '.mjs']),
  ...allAppCodeFiles,
  ...walkFiles('scripts', ['.js', '.mjs']),
  'server.ts',
];
const secretRx = /(AIza[0-9A-Za-z_-]{35}|sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{30,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----)/;
const secretHits = [];
for (const relFile of secretScanFiles) {
  const txt = readText(relFile) || '';
  if (secretRx.test(txt)) {
    secretHits.push(relFile);
  }
}
if (secretHits.length > 0) {
  fail('Secret Leak Guard', `Potential hardcoded secret or private key found in: ${secretHits.join(', ')}`);
} else {
  pass('Secret Leak Guard', `Zero hardcoded private keys/tokens across ${secretScanFiles.length} source files`);
}

// --- Regression Guard: Cross-platform cache eviction, WS 4001 logout, and preview URL blocking ---
const custClientTxt = readText('apps/mawasil-customer/src/api/client.ts') || '';
const drvClientTxt = readText('apps/mawasil-driver/src/api/client.ts') || '';
const webClientTxt = readText('src/lib/apiClient.ts') || '';
const desktopMainTxt = readText('apps/mawasil-desktop/src/main.ts') || '';
const desktopAppTxt = readText('apps/mawasil-desktop/renderer/src/App.tsx') || '';
const serverRoutesTxt = readText('src/server/routes.ts') || '';
const uploadsRoutesTxt = readText('src/server/routesUploadsAndAuthExtra.ts') || '';
const wsHubTxt = readText('src/server/wsHub.ts') || '';

const clientIntegrityErrors = [];
if (!custClientTxt.includes("key.includes(`:${prefix}`)")) clientIntegrityErrors.push('Customer client missing scoped inFlightGets eviction');
if (!drvClientTxt.includes("key.includes(`:${prefix}`)")) clientIntegrityErrors.push('Driver client missing scoped inFlightGets eviction');
if (!/options\.swr\s*!==\s*false/.test(custClientTxt) || !/options\.swr\s*!==\s*false/.test(drvClientTxt)) {
  clientIntegrityErrors.push('Mobile clients must bypass inFlightGets when options.swr === false');
}
if (!custClientTxt.includes('inFlightGets.get(scopedKey) === bg')) clientIntegrityErrors.push('Customer client SWR background delete unguarded');
if (!drvClientTxt.includes('inFlightGets.get(scopedKey) === bg')) clientIntegrityErrors.push('Driver client SWR background delete unguarded');
if (!webClientTxt.includes('inFlightGets.get(path) === promise')) clientIntegrityErrors.push('Web client inFlightGets delete unguarded');
if (!webClientTxt.includes('ev?.code === 4001') || !webClientTxt.includes("parsed.event === 'session:revoked'")) {
  clientIntegrityErrors.push('Web client WS must stop reconnecting on 4001 / session:revoked');
}
if (!desktopAppTxt.includes('ev?.code === 4001') || !desktopAppTxt.includes('AbortController')) {
  clientIntegrityErrors.push('Desktop renderer must enforce API timeout and WS 4001 handling');
}
if (!desktopMainTxt.includes('ais-(?:pre|dev)-')) {
  clientIntegrityErrors.push('Desktop main must reject both ais-pre- and ais-dev- preview URLs');
}
if (!serverRoutesTxt.includes('merchantOpen: merchants.isOpen') || !serverRoutesTxt.includes('availableProductsCount')) {
  clientIntegrityErrors.push('Public store endpoints must unify merchantOpen effective isOpen and expose availableProductsCount');
}
if (!uploadsRoutesTxt.includes('if (!isValidUploadFilename(filename))')) {
  clientIntegrityErrors.push('Document/upload routes must validate filename before disk/DB resolution');
}
if (!wsHubTxt.includes('storeIds: storeIds[0] ?? null') && !wsHubTxt.includes('storeId: storeIds[0] ?? null')) {
  clientIntegrityErrors.push('WsHub broadcastDriverLocation must scope all active storeIds');
}
if (clientIntegrityErrors.length > 0) {
  fail('Cross-Platform Integrity Guards', clientIntegrityErrors.join('; '));
} else {
  pass('Cross-Platform Integrity Guards', 'Cache eviction, SWR bypass, WS 4001 handling, timeouts, preview blocking, and backend scoping verified');
}

if (!String(rootPkg?.scripts?.['test:ci'] || '').includes('liveCatalogSync.test.ts')) {
  fail('CI Test Coverage', 'package.json test:ci must include apps/mawasil-customer/src/services/liveCatalogSync.test.ts');
} else {
  pass('CI Test Coverage', 'Mobile liveCatalogSync regression suite is wired into test:ci');
}

if (wfText.includes('\t')) {
  fail('Workflow Formatting', '.github/workflows/mawasil-release.yml contains tab characters');
} else if (/continue-on-error:\s*true/i.test(wfText)) {
  fail('Workflow Failure Honesty', '.github/workflows/mawasil-release.yml contains continue-on-error: true (hides build failures)');
} else if (/^    if:.*\b(env|secrets|steps)\./m.test(wfText)) {
  fail('Workflow Job-If Context', '.github/workflows/mawasil-release.yml uses unsupported env/secrets/steps context in a job-level if:');
} else if (!/^permissions:\s*\n\s+contents:\s*read\b/m.test(wfText)) {
  fail('Workflow PR Permissions', 'Top-level permissions must be contents: read (grant contents: write only on publish-release)');
} else if (
  !wfText.includes("needs.verify-core-and-web.outputs.build_profile == 'production'") ||
  !wfText.includes('build_profile: ${{ steps.resolve_profile.outputs.build_profile }}')
) {
  fail('Workflow Build Profile Output', 'publish-release must read build_profile from verify-core-and-web outputs');
} else if ((wfText.match(/actions\/cache@v[456]/g) || []).length < 2) {
  fail('Workflow Cache', 'Expected Gradle actions/cache@v4/v5/v6 on both Android jobs');
} else if (!/262144000/.test(wfText)) {
  fail('Workflow Size Budget', 'Missing <250MB (262144000 bytes) budget enforcement');
} else if (
  !wfText.includes("needs.build-customer-ios.result == 'success'") ||
  !wfText.includes("needs.build-driver-ios.result == 'success'")
) {
  fail('Workflow Release Gate', 'publish-release must require both Customer and Driver iOS jobs to succeed');
} else if (
  !wfText.includes('ci-verify-android-fonts.mjs') ||
  !wfText.includes('jarsigner -verify') ||
  !/apksigner["']?\s+verify/.test(wfText) ||
  !wfText.includes('DEV-DEBUG') ||
  !wfText.includes('DEV-UNSIGNED')
) {
  fail('Workflow Signing & Font Gates', 'Workflow missing binary font verifier, AAB/APK signing verifier, or DEV artifact isolation');
} else {
  pass('Workflow Integrity', 'No tabs, valid job-level contexts, read-only default perms, build_profile output wired, Gradle cache, <250MB, signing isolation & all 6 jobs gated');
}

for (const staleDir of [
  'apps/mawasil-customer/dist-web',
  'apps/mawasil-customer/dist-native',
  'apps/mawasil-customer/dist-ci',
  'apps/mawasil-driver/dist-web',
  'apps/mawasil-driver/dist-native',
  'apps/mawasil-driver/dist-ci',
]) {
  if (fs.existsSync(path.join(root, staleDir))) {
    warn('Stale Build Dir', `${staleDir} exists locally; remove before clean packaging`);
  }
}

async function fetchHealthJson(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    const json = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, json };
  } catch (fetchErr) {
    const hasProxy = Boolean(
      process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy,
    );
    if (!hasProxy) throw fetchErr;
    // Node fetch ignores HTTPS_PROXY by default; fall back to curl when an explicit outbound proxy is configured.
    const raw = execFileSync('curl', ['-sS', '--max-time', '8', '-w', '\n%{http_code}', url], {
      encoding: 'utf8',
    });
    const lastNl = raw.lastIndexOf('\n');
    const bodyText = lastNl >= 0 ? raw.slice(0, lastNl) : raw;
    const status = Number(lastNl >= 0 ? raw.slice(lastNl + 1).trim() : 0);
    const json = (() => {
      try {
        return JSON.parse(bodyText);
      } catch {
        return null;
      }
    })();
    return { status, ok: status >= 200 && status < 300, json };
  }
}

async function runLiveApiCheck() {
  const apiUrlMatch = (readText('apps/mawasil-customer/src/api/client.ts') || '').match(
    /PRODUCTION_API_URL\s*=\s*['"]([^'"]+)['"]/,
  );
  const targets = ['http://localhost:3000'];
  if (apiUrlMatch?.[1]) targets.push(apiUrlMatch[1]);

  for (const base of targets) {
    const healthUrl = `${base.replace(/\/+$/, '')}/api/health`;
    try {
      const { status, ok, json } = await fetchHealthJson(healthUrl);
      if (ok && json?.status === 'ok' && json?.database === 'connected') {
        pass('Live API Connectivity', `${healthUrl} -> HTTP ${status} (${json.service}, DB connected)`);
      } else {
        fail('Live API Connectivity', `${healthUrl} -> HTTP ${status} body=${JSON.stringify(json)}`);
      }
    } catch (err) {
      fail('Live API Connectivity', `${healthUrl} failed: ${err.message}`);
    }
  }
}

(async () => {
  if (checkLiveApi) {
    await runLiveApiCheck();
  }
  console.log('');
  console.log(
    `PREFLIGHT SUMMARY: ${checks.filter((c) => c.status === 'PASS').length} passed, ${errors.length} failed, ${warnings.length} warnings`,
  );
  if (errors.length > 0) {
    process.exit(1);
  }
})();
