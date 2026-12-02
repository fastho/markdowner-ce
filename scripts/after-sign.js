// electron-builder afterSign hook: puts the Quick Look extension into the signed app and
// seals the app again. It runs before the DMG/ZIP are created.
//
// The extension is added only now because electron-builder's signing would sign the
// extension's binary on its own, without the extension's sandbox entitlements.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const APPEX = path.join(root, 'build', 'quicklook', 'MarkdownerQuickLook.appex');

const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });

exports.default = async function afterSign(context) {
  if (context.electronPlatformName !== 'darwin') return;
  if (!fs.existsSync(APPEX)) {
    throw new Error('Quick-Look-Erweiterung fehlt – zuerst „npm run build:quicklook“ ausführen.');
  }
  const app = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  const plugins = path.join(app, 'Contents', 'PlugIns');
  const target = path.join(plugins, path.basename(APPEX));

  fs.mkdirSync(plugins, { recursive: true });
  fs.rmSync(target, { recursive: true, force: true });
  run('ditto', [APPEX, target]); // keeps the extension's own signature

  // Seal the app again (ad-hoc), keeping what electron-builder signed it with.
  run('codesign', [
    '--force', '--sign', '-', '--timestamp=none',
    '--preserve-metadata=entitlements,requirements,flags,runtime',
    app,
  ]);
  run('codesign', ['--verify', '--deep', '--strict', app]);
  console.log('  • Quick Look eingebunden: Contents/PlugIns/' + path.basename(APPEX));
};
