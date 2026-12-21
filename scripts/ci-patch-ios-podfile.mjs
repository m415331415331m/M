import fs from 'node:fs';
import path from 'node:path';

const cwd = process.cwd();
const pfPath = path.join(cwd, 'ios', 'Podfile');
let content = fs.readFileSync(pfPath, 'utf8');

const snippet = [
  '',
  '    installer.pods_project.targets.each do |t|',
  '      t.build_configurations.each do |bc|',
  '        bc.build_settings["ENABLE_BITCODE"] = "NO"',
  '        bc.build_settings["SWIFT_OPTIMIZATION_LEVEL"] = "-Osize"',
  '        if ENV["IOS_CERTIFICATE_BASE64"].to_s.empty?',
  '          bc.build_settings["CODE_SIGNING_ALLOWED"] = "NO"',
  '          bc.build_settings["CODE_SIGNING_REQUIRED"] = "NO"',
  '          bc.build_settings["CODE_SIGN_IDENTITY"] = ""',
  '          bc.build_settings["EXPANDED_CODE_SIGN_IDENTITY"] = ""',
  '        end',
  '      end',
  '    end',
].join('\n');

if (!content.includes('CODE_SIGNING_ALLOWED')) {
  content = content.replace(
    /post_install do \|installer\|/,
    `post_install do |installer|${snippet}`,
  );
  fs.writeFileSync(pfPath, content, 'utf8');
}

console.log(`Patched iOS Podfile in ${cwd}`);
