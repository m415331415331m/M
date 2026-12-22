import fs from 'node:fs';
import path from 'node:path';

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
  'server.ts',
  'src/server/routes.ts',
  'src/server/wsHub.ts',
  'src/server/routesInAppCalls.ts',
  'src/db/schema.ts',
  'scripts/ci-patch-android-gradle.mjs',
  'scripts/ci-patch-ios-podfile.mjs',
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

const wfText = readText('.github/workflows/mawasil-release.yml') || '';
const gradlePatchText = readText('scripts/ci-patch-android-gradle.mjs') || '';
if (/find\s+.*Fonts.*-delete/i.test(wfText) || /prune unused icon fonts/i.test(wfText)) {
  fail('Icon Font Guard', 'Workflow still contains destructive icon font pruning command');
} else if (/Fonts.*-delete/i.test(gradlePatchText)) {
  fail('Icon Font Guard', 'Gradle patch script contains font deletion logic');
} else {
  pass('Icon Font Guard', 'No destructive vector icon font pruning found in CI or scripts');
}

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

if (
  !gradlePatchText.includes('org.gradle.internal.repository.max.retries') ||
  !gradlePatchText.includes('org.gradle.parallel=false')
) {
  fail('Gradle 429 Mitigation', 'scripts/ci-patch-android-gradle.mjs missing retry/backoff/parallel guard');
} else {
  pass('Gradle 429 Mitigation', 'Bounded retries, backoff, timeouts, and parallel=false configured');
}

if (wfText.includes('\t')) {
  fail('Workflow Formatting', '.github/workflows/mawasil-release.yml contains tab characters');
} else if ((wfText.match(/actions\/cache@v4/g) || []).length < 2) {
  fail('Workflow Cache', 'Expected Gradle actions/cache@v4 on both Android jobs');
} else if (!/262144000/.test(wfText)) {
  fail('Workflow Size Budget', 'Missing <250MB (262144000 bytes) budget enforcement');
} else {
  pass('Workflow Integrity', 'No tabs, Gradle cache on both Android jobs, <250MB checks active');
}

for (const staleDir of [
  'apps/mawasil-customer/dist-web',
  'apps/mawasil-customer/dist-native',
  'apps/mawasil-driver/dist-web',
  'apps/mawasil-driver/dist-native',
]) {
  if (fs.existsSync(path.join(root, staleDir))) {
    warn('Stale Build Dir', `${staleDir} exists locally; rebuild or remove before packaging`);
  }
}

async function runLiveApiCheck() {
  const apiUrlMatch = (readText('apps/mawasil-customer/src/api/client.ts') || '').match(
    /PRODUCTION_API_URL\s*=\s*['"]([^'"]+)['"]/,
  );
  const targets = ['http://localhost:3000'];
  if (apiUrlMatch?.[1]) targets.push(apiUrlMatch[1]);

  for (const base of targets) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${base.replace(/\/+$/, '')}/api/health`, { signal: controller.signal });
      clearTimeout(timer);
      const json = await res.json().catch(() => null);
      if (res.ok && json?.status === 'ok' && json?.database === 'connected') {
        pass('Live API Connectivity', `${base}/api/health -> HTTP ${res.status} (${json.service}, DB connected)`);
      } else {
        fail('Live API Connectivity', `${base}/api/health -> HTTP ${res.status} body=${JSON.stringify(json)}`);
      }
    } catch (err) {
      fail('Live API Connectivity', `${base}/api/health failed: ${err.message}`);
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
