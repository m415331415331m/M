import fs from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
const gpPath = path.join(cwd, 'android', 'gradle.properties');
let gp = fs.readFileSync(gpPath, 'utf8');
gp = gp.replace(
  /^org\.gradle\.jvmargs=.*/m,
  'org.gradle.jvmargs=-Xmx3072m -XX:MaxMetaspaceSize=768m -Dfile.encoding=UTF-8',
);

const extraProps = [
  'android.enableProguardInReleaseBuilds=true',
  'android.enableShrinkResourcesInReleaseBuilds=true',
  'android.enableR8.fullMode=true',
  'android.enablePngCrunchInReleaseBuilds=true',
  'EX_DEV_CLIENT_NETWORK_INSPECTOR=false',
  'reactNativeArchitectures=armeabi-v7a,arm64-v8a',
  'org.gradle.daemon=false',
  'org.gradle.parallel=false',
  'org.gradle.workers.max=2',
  'systemProp.org.gradle.internal.http.connectionTimeout=120000',
  'systemProp.org.gradle.internal.http.socketTimeout=120000',
  'systemProp.org.gradle.internal.repository.max.retries=5',
  'systemProp.org.gradle.internal.repository.initial.backoff=2000',
];

for (const prop of extraProps) {
  const key = prop.split('=')[0];
  const rx = new RegExp(`^${key.replace(/\./g, '\\.')}=.*$`, 'm');
  gp = rx.test(gp) ? gp.replace(rx, prop) : `${gp}\n${prop}`;
}
fs.writeFileSync(gpPath, `${gp.trimEnd()}\n`, 'utf8');

// Preserve Metro-bundled raw fonts (@expo/vector-icons Ionicons.ttf, etc.) and JS-resolved image assets
// when AGP Resource Shrinker (android.enableShrinkResourcesInReleaseBuilds=true) runs over Hermes bytecode.
const rawResDir = path.join(cwd, 'android', 'app', 'src', 'main', 'res', 'raw');
fs.mkdirSync(rawResDir, { recursive: true });
const keepXmlPath = path.join(rawResDir, 'keep.xml');
fs.writeFileSync(
  keepXmlPath,
  [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<resources xmlns:tools="http://schemas.android.com/tools"',
    '    tools:shrinkMode="safe"',
    '    tools:keep="@raw/*,@font/*,@drawable/node_modules_*,@drawable/assets_*" />',
    '',
  ].join('\n'),
  'utf8',
);

// Audit settings.gradle & root build.gradle for duplicate Maven repository entries
for (const rel of ['android/settings.gradle', 'android/build.gradle']) {
  const full = path.join(cwd, rel);
  if (!fs.existsSync(full)) continue;
  const content = fs.readFileSync(full, 'utf8');
  const mavenCentralCount = (content.match(/\bmavenCentral\s*\(\s*\)/g) || []).length;
  const googleCount = (content.match(/\bgoogle\s*\(\s*\)/g) || []).length;
  if (mavenCentralCount > 2 || googleCount > 2) {
    console.warn(`[Gradle Audit] Note: ${rel} declares google()=${googleCount}, mavenCentral()=${mavenCentralCount}`);
  }
}

const bgPath = path.join(cwd, 'android', 'app', 'build.gradle');
let bg = fs.readFileSync(bgPath, 'utf8');

if (!bg.includes('resourceConfigurations')) {
  const next = bg.replace(
    /^(\s*)defaultConfig\s*\{/m,
    '$1defaultConfig {\n$1    resourceConfigurations += ["ar", "en"]',
  );
  if (next === bg) {
    throw new Error(`Could not locate defaultConfig block in ${bgPath}`);
  }
  bg = next;
}

if (!bg.includes('debugSymbolLevel')) {
  const next = bg.replace(
    /^(\s*)release\s*\{/m,
    '$1release {\n$1    ndk {\n$1        debugSymbolLevel = "NONE"\n$1    }',
  );
  if (next === bg) {
    throw new Error(`Could not locate buildTypes.release block in ${bgPath}`);
  }
  bg = next;
}

if (!bg.includes('DebugProbesKt.bin')) {
  const next = bg.replace(
    /^android\s*\{/m,
    'android {\n    packaging {\n        resources {\n            excludes += ["META-INF/*.kotlin_module", "META-INF/LICENSE*", "META-INF/NOTICE*", "DebugProbesKt.bin"]\n        }\n    }',
  );
  if (next === bg) {
    throw new Error(`Could not locate android block in ${bgPath}`);
  }
  bg = next;
}

fs.writeFileSync(bgPath, bg, 'utf8');

const pgPath = path.join(cwd, 'android', 'app', 'proguard-rules.pro');
let pg = fs.existsSync(pgPath) ? fs.readFileSync(pgPath, 'utf8') : '';
if (!pg.includes('-keep class com.wesal.**')) {
  pg += [
    '',
    '-keep class com.wesal.** { *; }',
    '-keep class expo.modules.** { *; }',
    '-keep class expo.modules.font.** { *; }',
    '-keep class com.oblador.vectoricons.** { *; }',
    '-keep class com.facebook.react.** { *; }',
    '-keep class com.facebook.react.turbomodule.** { *; }',
    '-keep class com.facebook.hermes.** { *; }',
    '-dontwarn okhttp3.**',
    '-dontwarn okio.**',
    '-dontwarn javax.annotation.**',
    '',
  ].join('\n');
  fs.writeFileSync(pgPath, pg, 'utf8');
}

console.log(`Patched Android release Gradle, R8 keep.xml & ProGuard config in ${cwd}`);
