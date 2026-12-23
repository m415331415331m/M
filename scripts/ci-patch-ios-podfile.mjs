import fs from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
const iosDir = path.join(cwd, 'ios');
const pfPath = path.join(iosDir, 'Podfile');
let content = fs.readFileSync(pfPath, 'utf8');

// Disable Dev Client Network Inspector in release Podfile.properties.json if present
const propsPath = path.join(iosDir, 'Podfile.properties.json');
if (fs.existsSync(propsPath)) {
  try {
    const props = JSON.parse(fs.readFileSync(propsPath, 'utf8'));
    props['EX_DEV_CLIENT_NETWORK_INSPECTOR'] = 'false';
    fs.writeFileSync(propsPath, `${JSON.stringify(props, null, 2)}\n`, 'utf8');
  } catch {
    // non-fatal
  }
}

const wesalRubyHelper = [
  '    apply_wesal_ios_settings = lambda do |t|',
  '      t.build_configurations.each do |bc|',
  '        bc.build_settings["ENABLE_BITCODE"] = "NO"',
  '        bc.build_settings["ENABLE_USER_SCRIPT_SANDBOXING"] = "NO"',
  '        dep = bc.build_settings["IPHONEOS_DEPLOYMENT_TARGET"].to_s',
  '        if !dep.empty? && dep.to_f < 15.1',
  '          bc.build_settings["IPHONEOS_DEPLOYMENT_TARGET"] = "15.1"',
  '        end',
  '        # Fix {fmt} 11.0.2 C++20 consteval failure on Xcode 16.3+ / Xcode 26 Apple Clang',
  '        defs = bc.build_settings["GCC_PREPROCESSOR_DEFINITIONS"] || ["$(inherited)"]',
  '        defs = [defs] if defs.is_a?(String)',
  '        defs = defs.dup',
  '        defs << "FMT_USE_CONSTEVAL=0" unless defs.any? { |d| d.to_s.include?("FMT_USE_CONSTEVAL") }',
  '        bc.build_settings["GCC_PREPROCESSOR_DEFINITIONS"] = defs',
  '        cpp_flags = bc.build_settings["OTHER_CPLUSPLUSFLAGS"] || ["$(inherited)"]',
  '        cpp_flags = [cpp_flags] if cpp_flags.is_a?(String)',
  '        cpp_flags = cpp_flags.dup',
  '        cpp_flags << "-DFMT_USE_CONSTEVAL=0" unless cpp_flags.any? { |f| f.to_s.include?("FMT_USE_CONSTEVAL") }',
  '        bc.build_settings["OTHER_CPLUSPLUSFLAGS"] = cpp_flags',
  '        if bc.name == "Release"',
  '          bc.build_settings["DEAD_CODE_STRIPPING"] = "YES"',
  '          bc.build_settings["STRIP_INSTALLED_PRODUCT"] = "YES"',
  '          bc.build_settings["SWIFT_OPTIMIZATION_LEVEL"] = "-Osize"',
  '          bc.build_settings["GCC_OPTIMIZATION_LEVEL"] = "s"',
  '          bc.build_settings["DEBUG_INFORMATION_FORMAT"] = "dwarf"',
  '        end',
  '        if ENV["WESAL_FORCE_UNSIGNED"] == "true" || ENV["IOS_CERTIFICATE_BASE64"].to_s.empty?',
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
  '    installer.aggregate_targets.map(&:user_project).uniq.each do |user_proj|',
  '      user_proj.targets.each { |t| apply_wesal_ios_settings.call(t) }',
  '    end',
  '    fmt_base = File.join(installer.sandbox.root.to_s, "fmt", "include", "fmt", "base.h")',
  '    if File.exist?(fmt_base)',
  '      txt = File.read(fmt_base)',
  '      patched = txt.gsub(/#\\s*define FMT_USE_CONSTEVAL 1/, "#  define FMT_USE_CONSTEVAL 0")',
  '      if patched != txt',
  '        File.chmod(0644, fmt_base) rescue nil',
  '        File.write(fmt_base, patched)',
  '        Pod::UI.puts "[WESAL iOS Patch] Patched fmt/include/fmt/base.h FMT_USE_CONSTEVAL => 0"',
  '      end',
  '    end',
].join('\n');

if (!content.includes('FMT_USE_CONSTEVAL')) {
  const rnPostInstallRx = /(react_native_post_install\s*\([\s\S]*?\)\s*\n)/;
  if (rnPostInstallRx.test(content)) {
    content = content.replace(rnPostInstallRx, `$1\n${wesalRubyHelper}\n`);
  } else if (/post_install do \|installer\|/.test(content)) {
    const endIdx = content.lastIndexOf('\n  end');
    if (endIdx !== -1) {
      content = `${content.slice(0, endIdx)}\n${wesalRubyHelper}\n${content.slice(endIdx)}`;
    } else {
      content = content.replace(/post_install do \|installer\|/, `post_install do |installer|\n${wesalRubyHelper}`);
    }
  } else {
    content = `${content.trimEnd()}\n\npost_install do |installer|\n${wesalRubyHelper}\nend\n`;
  }
  fs.writeFileSync(pfPath, content, 'utf8');
}

// Patch main Xcode project settings consistently (including FMT_USE_CONSTEVAL=0 and unsigned fallback)
if (fs.existsSync(iosDir)) {
  const entries = fs.readdirSync(iosDir);
  for (const entry of entries) {
    if (!entry.endsWith('.xcodeproj')) continue;
    const pbxPath = path.join(iosDir, entry, 'project.pbxproj');
    if (!fs.existsSync(pbxPath)) continue;
    let pbx = fs.readFileSync(pbxPath, 'utf8');
    if (process.env.WESAL_FORCE_UNSIGNED === 'true' || !process.env.IOS_CERTIFICATE_BASE64) {
      pbx = pbx.replace(/ProvisioningStyle = Automatic;/g, 'ProvisioningStyle = Manual;');
      pbx = pbx.replace(/CODE_SIGN_STYLE = Automatic;/g, 'CODE_SIGN_STYLE = Manual;');
    }
    pbx = pbx.replace(/ENABLE_USER_SCRIPT_SANDBOXING = YES;/g, 'ENABLE_USER_SCRIPT_SANDBOXING = NO;');
    fs.writeFileSync(pbxPath, pbx, 'utf8');
  }
}

console.log(`Patched iOS Podfile (FMT_USE_CONSTEVAL=0 + Xcode 26 settings) in ${cwd}`);
