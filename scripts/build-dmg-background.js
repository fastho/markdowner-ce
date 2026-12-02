// Renders build/dmg-background.svg into build/background.tiff (1x + 2x for Retina),
// used by electron-builder as the DMG window background.
// Run with: npm run build:dmg-background  (macOS, uses tiffutil)
const { app, BrowserWindow } = require('electron');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BUILD = path.join(__dirname, '..', 'build');
const WIDTH = 660;
const HEIGHT = 420;

app.whenReady().then(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'markdowner-dmg-'));
  const svg = fs.readFileSync(path.join(BUILD, 'dmg-background.svg'), 'utf8');
  const win = new BrowserWindow({
    width: WIDTH * 2, height: HEIGHT * 2, show: false, frame: false, useContentSize: true,
    webPreferences: { offscreen: true },
  });
  const html = `<html><head><meta charset="utf-8"></head><body style="margin:0">${svg.replace('<svg ', `<svg width="${WIDTH * 2}" height="${HEIGHT * 2}" `)}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8;base64,' + Buffer.from(html, 'utf8').toString('base64'));
  await new Promise((r) => setTimeout(r, 500));
  const img = await win.webContents.capturePage();

  const one = path.join(tmp, 'background.png');
  const two = path.join(tmp, 'background@2x.png');
  fs.writeFileSync(one, img.resize({ width: WIDTH, height: HEIGHT, quality: 'best' }).toPNG());
  fs.writeFileSync(two, img.resize({ width: WIDTH * 2, height: HEIGHT * 2, quality: 'best' }).toPNG());
  execFileSync('tiffutil', ['-cathidpicheck', one, two, '-out', path.join(BUILD, 'background.tiff')]);
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('build/background.tiff erzeugt');
  app.exit(0);
});
