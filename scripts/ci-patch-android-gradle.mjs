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
  'reactNativeArchitectures=armeabi-v7a,arm64-v8a',
  'org.gradle.daemon=false',
];

for (const prop of extraProps) {
  const key = prop.split('=')[0];
  const rx = new RegExp(`^${key.replace(/\./g, '\\.')}=.*$`, 'm');
  gp = rx.test(gp) ? gp.replace(rx, prop) : `${gp}\n${prop}`;
}
fs.writeFileSync(gpPath, `${gp.trimEnd()}\n`, 'utf8');

const bgPath = path.join(cwd, 'android', 'app', 'build.gradle');
let bg = fs.readFileSync(bgPath, 'utf8');
if (!bg.includes('resourceConfigurations')) {
  bg = bg.replace(
    /defaultConfig\s*\{/,
    'defaultConfig {\n        resourceConfigurations += ["ar", "en"]',
  );
}
if (!bg.includes('debugSymbolLevel')) {
  bg = bg.replace(
    /buildTypes\s*\{\s*release\s*\{/,
    'buildTypes {\n        release {\n            ndk {\n                debugSymbolLevel = "NONE"\n            }',
  );
}
if (!bg.includes('DebugProbesKt.bin')) {
  bg = bg.replace(
    /android\s*\{/,
    'android {\n    packagingOptions {\n        resources {\n            excludes += ["META-INF/*.kotlin_module", "META-INF/LICENSE*", "META-INF/NOTICE*", "DebugProbesKt.bin"]\n        }\n    }',
  );
}
fs.writeFileSync(bgPath, bg, 'utf8');

const pgPath = path.join(cwd, 'android', 'app', 'proguard-rules.pro');
let pg = fs.existsSync(pgPath) ? fs.readFileSync(pgPath, 'utf8') : '';
if (!pg.includes('-keep class com.wesal.**')) {
  pg +=
    '\n-keep class com.wesal.** { *; }\n-keep class expo.modules.** { *; }\n-keep class com.facebook.react.** { *; }\n-keep class com.facebook.hermes.** { *; }\n-dontwarn okhttp3.**\n-dontwarn okio.**\n';
  fs.writeFileSync(pgPath, pg, 'utf8');
}

console.log(`Patched Android release Gradle & ProGuard config in ${cwd}`);
