import fs from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
const iosDir = path.join(cwd, 'ios');
const pfPath = path.join(iosDir, 'Podfile');
let content = fs.readFileSync(pfPath, 'utf8');

const snippet = [
  '',
  '    apply_wesal_ios_settings = lambda do |t|',
  '      t.build_configurations.each do |bc|',
  '        bc.build_settings["ENABLE_BITCODE"] = "NO"',
  '        bc.build_settings["SWIFT_OPTIMIZATION_LEVEL"] = "-Osize"',
  '        bc.build_settings["ENABLE_USER_SCRIPT_SANDBOXING"] = "NO"',
  '        if ENV["IOS_CERTIFICATE_BASE64"].to_s.empty?',
  '          bc.build_settings["CODE_SIGNING_ALLOWED"] = "NO"',
  '          bc.build_settings["CODE_SIGNING_REQUIRED"] = "NO"',
  '          bc.build_settings["CODE_SIGN_IDENTITY"] = ""',
  '          bc.build_settings["EXPANDED_CODE_SIGN_IDENTITY"] = ""',
  '          bc.build_settings["DEVELOPMENT_TEAM"] = ""',
  '          bc.build_settings["PROVISIONING_PROFILE_SPECIFIER"] = ""',
  '          bc.build_settings["CODE_SIGN_STYLE"] = "Manual"',
  '        end',
  '      end',
  '    end',
  '    installer.pods_project.targets.each { |t| apply_wesal_ios_settings.call(t) }',
  '    installer.generated_projects.each do |proj|',
  '      proj.targets.each { |t| apply_wesal_ios_settings.call(t) }',
  '    end',
].join('\n');

if (!content.includes('apply_wesal_ios_settings')) {
  if (/post_install do \|installer\|/.test(content)) {
    content = content.replace(
      /post_install do \|installer\|/,
      `post_install do |installer|${snippet}`,
    );
  } else {
    content = `${content.trimEnd()}\n\npost_install do |installer|${snippet}\nend\n`;
  }
  fs.writeFileSync(pfPath, content, 'utf8');
}

// When building unsigned (.ipa without Apple certificates), disable User Script Sandboxing and automatic team signing on main Xcode project
if (!process.env.IOS_CERTIFICATE_BASE64 && fs.existsSync(iosDir)) {
  const entries = fs.readdirSync(iosDir);
  for (const entry of entries) {
    if (!entry.endsWith('.xcodeproj')) continue;
    const pbxPath = path.join(iosDir, entry, 'project.pbxproj');
    if (!fs.existsSync(pbxPath)) continue;
    let pbx = fs.readFileSync(pbxPath, 'utf8');
    pbx = pbx.replace(/ProvisioningStyle = Automatic;/g, 'ProvisioningStyle = Manual;');
    pbx = pbx.replace(/CODE_SIGN_STYLE = Automatic;/g, 'CODE_SIGN_STYLE = Manual;');
    pbx = pbx.replace(/ENABLE_USER_SCRIPT_SANDBOXING = YES;/g, 'ENABLE_USER_SCRIPT_SANDBOXING = NO;');
    fs.writeFileSync(pbxPath, pbx, 'utf8');
  }
}

console.log(`Patched iOS Podfile & Xcode signing settings in ${cwd}`);
