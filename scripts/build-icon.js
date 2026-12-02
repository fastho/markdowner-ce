// Renders build/icon.svg (128 px and up) and build/icon-small.svg (16/32 px) into
// build/icon.png and build/icon.icns. Run with: npm run build:icon  (macOS, uses iconutil)
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BUILD = path.join(__dirname, '..', 'build');
const SET = fs.mkdtempSync(path.join(os.tmpdir(), 'markdowner-icon-')) + '/icon.iconset';

let win;
async function render(file) {
  const svg = fs.readFileSync(path.join(BUILD, file), 'utf8').replace('<svg ', '<svg width="1024" height="1024" ');
  const html = `<html><body style="margin:0;background:transparent">${svg}</body></html>`;
  await win.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
  await new Promise((r) => setTimeout(r, 500));
  return (await win.webContents.capturePage()).resize({ width: 1024, height: 1024, quality: 'best' });
}

app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 1024, height: 1024, show: false, transparent: true, frame: false, useContentSize: true,
    webPreferences: { offscreen: true },
  });
  const large = await render('icon.svg');
  const small = await render('icon-small.svg');
  fs.mkdirSync(SET, { recursive: true });
  const sizes = [
    ['icon_16x16.png', small, 16], ['icon_16x16@2x.png', small, 32],
    ['icon_32x32.png', small, 32], ['icon_32x32@2x.png', small, 64],
    ['icon_128x128.png', large, 128], ['icon_128x128@2x.png', large, 256],
    ['icon_256x256.png', large, 256], ['icon_256x256@2x.png', large, 512],
    ['icon_512x512.png', large, 512], ['icon_512x512@2x.png', large, 1024],
  ];
  for (const [name, img, px] of sizes) {
    fs.writeFileSync(path.join(SET, name), img.resize({ width: px, height: px, quality: 'best' }).toPNG());
  }
  fs.writeFileSync(path.join(BUILD, 'icon.png'), large.toPNG());
  execFileSync('iconutil', ['-c', 'icns', SET, '-o', path.join(BUILD, 'icon.icns')]);
  fs.rmSync(path.dirname(SET), { recursive: true, force: true });
  console.log('build/icon.png und build/icon.icns erzeugt');
  app.exit(0);
});
