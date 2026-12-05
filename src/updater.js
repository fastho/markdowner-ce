/*
 * Update notice with download (no self-replacement: that needs an Apple Developer ID).
 *
 * Each release of the edition's public GitHub repo carries two assets:
 *   update.json      { app, edition, version, file, size, sha256, published }
 *   update.json.sig  Ed25519 signature (base64) of the exact bytes of update.json
 * The public key ships with the app (edition.json); the private key never leaves the
 * maintainer's Mac. So even a compromised GitHub account cannot push a fake update:
 * the manifest must verify, and the DMG must match the size and SHA-256 it names.
 */
const { app, net, dialog, shell, BrowserWindow } = require('electron');
const crypto = require('crypto');
const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');

const CHECK_INTERVAL = 6 * 60 * 60 * 1000; // 6 h
const FIRST_CHECK_DELAY = 20 * 1000;
const MAX_MANIFEST_BYTES = 64 * 1024;
const MAX_DMG_BYTES = 600 * 1024 * 1024;

/**
 * Release notes are Markdown (GitHub renders them), but the native macOS dialog shows plain
 * text only. Turn the common syntax into readable text.
 */
function markdownToPlainText(md) {
  return String(md || '')
    .replace(/\r\n/g, '\n')
    .replace(/```[^\n]*\n([\s\S]*?)```/g, '$1')            // code blocks: keep the code
    .replace(/^ {0,3}#{1,6}[ \t]+(.*?)[ \t]*#*[ \t]*$/gm, '$1') // headings
    .replace(/^ {0,3}(?:[-*_][ \t]*){3,}$/gm, '')             // horizontal rules
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')                 // images: alt text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')                  // links: link text
    .replace(/(\*\*|__)(.+?)\1/g, '$2')                       // bold
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2') // italic *x*
    .replace(/(^|\W)_(?!\s)([^_\n]+?)_(?!\w)/g, '$1$2')       // italic _x_
    .replace(/~~(.+?)~~/g, '$1')                              // strikethrough
    .replace(/`([^`\n]+)`/g, '$1')                            // inline code
    .replace(/^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/gm, '$1• ') // task list items
    .replace(/^([ \t]*)[-*+][ \t]+/gm, '$1• ')                // bullet lists
    .replace(/^ {0,3}>[ \t]?/gm, '')                          // quotes
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? m.slice(1).map(Number) : null;
}

function isNewer(candidate, current) {
  const a = parseVersion(candidate);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

function createUpdater({ edition, sendToWindows }) {
  const cfg = edition.updates || null;
  const settingsFile = () => path.join(app.getPath('userData'), 'updater.json');
  let settings = { autoCheck: true, skipVersion: null, lastCheck: 0 };
  let available = null; // { version, notes, pageUrl, download: { file, size, sha256 }, dmgUrl }
  let downloading = false;
  let timer = null;

  // During development a local test feed may be used; packaged apps only talk to GitHub.
  const devFeed = !app.isPackaged ? process.env.MARKDOWNER_UPDATE_FEED : null;
  const feedUrl = () => devFeed || (cfg && `https://api.github.com/repos/${cfg.repo}/releases/latest`);
  const assetUrlOk = (url) => {
    if (devFeed) return url.startsWith(new URL(devFeed).origin + '/');
    return url.startsWith(`https://github.com/${cfg.repo}/releases/download/`);
  };
  const pageUrlOk = (url) => devFeed ? true : typeof url === 'string' && url.startsWith(`https://github.com/${cfg.repo}/releases/`);

  const devKey = !app.isPackaged && process.env.MARKDOWNER_UPDATE_PUBLIC_KEY_FILE;
  const enabled = () => !!(cfg && cfg.repo && (cfg.publicKey || devKey));

  function publicKey() {
    if (devKey) return fsSync.readFileSync(devKey, 'utf8');
    return cfg.publicKey;
  }

  async function loadSettings() {
    try {
      settings = { ...settings, ...JSON.parse(await fs.readFile(settingsFile(), 'utf8')) };
    } catch { /* defaults */ }
  }
  async function saveSettings() {
    await fs.mkdir(path.dirname(settingsFile()), { recursive: true });
    await fs.writeFile(settingsFile(), JSON.stringify(settings, null, 2), 'utf8');
  }

  const headers = {
    'User-Agent': `Markdowner-Updater/${app.getVersion()}`,
    Accept: 'application/vnd.github+json',
  };

  async function fetchBytes(url, limit) {
    const res = await net.fetch(url, { headers, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status} für ${new URL(url).host}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > limit) throw new Error('Antwort zu groß');
    return buf;
  }

  /** Looks for a newer release; returns the update info or null. Throws on failures. */
  async function check() {
    if (!enabled()) throw new Error('Updates sind für diese Edition nicht eingerichtet.');
    const release = JSON.parse((await fetchBytes(feedUrl(), 2 * 1024 * 1024)).toString('utf8'));
    settings.lastCheck = Date.now();
    saveSettings().catch(() => {});
    const version = String(release.tag_name || '').replace(/^v/, '');
    if (!isNewer(version, app.getVersion())) {
      available = null;
      return null;
    }
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const asset = (name) => assets.find((a) => a && a.name === name);
    const manifestAsset = asset('update.json');
    const sigAsset = asset('update.json.sig');
    if (!manifestAsset || !sigAsset) throw new Error('Das Release enthält keine signierten Update-Daten.');
    for (const a of [manifestAsset, sigAsset]) {
      if (!assetUrlOk(a.browser_download_url)) throw new Error('Unerwartete Download-Adresse im Release.');
    }
    const manifestBytes = await fetchBytes(manifestAsset.browser_download_url, MAX_MANIFEST_BYTES);
    const signature = Buffer.from((await fetchBytes(sigAsset.browser_download_url, 4096)).toString('utf8').trim(), 'base64');
    const valid = crypto.verify(null, manifestBytes, crypto.createPublicKey(publicKey()), signature);
    if (!valid) throw new Error('Die Signatur der Update-Daten ist ungültig – das Update wird ignoriert.');
    const manifest = JSON.parse(manifestBytes.toString('utf8'));
    if (manifest.app !== 'markdowner' || manifest.edition !== edition.id || manifest.version !== version) {
      throw new Error('Die Update-Daten passen nicht zu diesem Release.');
    }
    // One DMG per processor ("downloads"); releases up to 0.8.0 had only the arm64 one,
    // in the top-level fields.
    const entry = manifest.downloads && typeof manifest.downloads === 'object'
      ? manifest.downloads[process.arch]
      : (process.arch === 'arm64' ? manifest : null);
    if (!entry) throw new Error('Das Release enthält keine Installationsdatei für diesen Mac.');
    if (!/^[A-Za-z0-9._-]+\.dmg$/.test(entry.file) || !/^[a-f0-9]{64}$/.test(entry.sha256)
      || !(entry.size > 0 && entry.size <= MAX_DMG_BYTES)) {
      throw new Error('Die Update-Daten sind unvollständig.');
    }
    const dmgAsset = asset(entry.file);
    if (!dmgAsset || !assetUrlOk(dmgAsset.browser_download_url)) throw new Error('Die Installationsdatei fehlt im Release.');
    available = {
      version,
      notes: markdownToPlainText(release.body).slice(0, 4000),
      pageUrl: pageUrlOk(release.html_url) ? release.html_url : null,
      download: { file: entry.file, size: entry.size, sha256: entry.sha256 },
      dmgUrl: dmgAsset.browser_download_url,
    };
    return available;
  }

  function notifyWindows() {
    if (!available || settings.skipVersion === available.version) return;
    sendToWindows('update-available', { version: available.version, current: app.getVersion() });
  }

  async function autoCheck() {
    if (!settings.autoCheck || !enabled() || downloading) return;
    try {
      if (await check()) notifyWindows();
    } catch (err) {
      console.warn('Update-Prüfung fehlgeschlagen:', err.message);
    }
  }

  async function uniqueDownloadPath(name) {
    const dir = app.getPath('downloads');
    const { name: base, ext } = path.parse(name);
    let target = path.join(dir, name);
    for (let i = 1; fsSync.existsSync(target); i++) target = path.join(dir, `${base}-${i}${ext}`);
    return target;
  }

  async function download(parent) {
    if (!available || downloading) return;
    downloading = true;
    const { download: manifest, dmgUrl, version } = available;
    sendToWindows('update-progress', { version, percent: 0 });
    try {
      const res = await net.fetch(dmgUrl, { headers: { 'User-Agent': headers['User-Agent'] }, redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const hash = crypto.createHash('sha256');
      const chunks = [];
      let received = 0;
      let lastPercent = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        if (received > manifest.size) throw new Error('Die Datei ist größer als angekündigt.');
        hash.update(value);
        chunks.push(Buffer.from(value));
        const percent = Math.floor((received / manifest.size) * 100);
        if (percent >= lastPercent + 5) {
          lastPercent = percent;
          sendToWindows('update-progress', { version, percent });
        }
      }
      if (received !== manifest.size || hash.digest('hex') !== manifest.sha256) {
        throw new Error('Die geladene Datei stimmt nicht mit der signierten Prüfsumme überein.');
      }
      const target = await uniqueDownloadPath(manifest.file);
      await fs.writeFile(target, Buffer.concat(chunks));
      sendToWindows('update-progress', { version, percent: 100, done: true });
      const openError = await shell.openPath(target);
      const { response } = await dialog.showMessageBox(parent, {
        type: 'info',
        buttons: ['Markdowner beenden', 'Später'],
        defaultId: 0,
        cancelId: 1,
        message: `Markdowner ${version} wurde geladen und geprüft.`,
        detail: (openError ? `Die Datei liegt in „Downloads“: ${path.basename(target)}\n\n` : '')
          + 'So installierst du das Update:\n1. Markdowner beenden.\n2. Im geöffneten Fenster Markdowner auf „Programme“ ziehen und „Ersetzen“ wählen.\n3. Markdowner wieder starten.',
      });
      if (response === 0) app.quit();
    } catch (err) {
      sendToWindows('update-progress', { version, failed: true });
      dialog.showMessageBox(parent, {
        type: 'error',
        message: 'Das Update konnte nicht geladen werden.',
        detail: err.message,
      });
    } finally {
      downloading = false;
    }
  }

  /** Dialog with the release notes and the choice to download. */
  async function offer(parent) {
    if (!available) return;
    const { response } = await dialog.showMessageBox(parent, {
      type: 'info',
      buttons: ['Herunterladen', 'Später', 'Diese Version überspringen'].concat(available.pageUrl ? ['Auf GitHub ansehen'] : []),
      defaultId: 0,
      cancelId: 1,
      message: `Markdowner ${available.version} ist verfügbar`,
      detail: `Du verwendest Version ${app.getVersion()}.\n\n${available.notes || 'Keine Versionshinweise.'}`,
    });
    if (response === 0) download(parent);
    if (response === 2) {
      settings.skipVersion = available.version;
      saveSettings().catch(() => {});
    }
    if (response === 3 && available.pageUrl) shell.openExternal(available.pageUrl);
  }

  /** "Nach Updates suchen …" from the menu: always answers. */
  async function checkManually(parent) {
    if (!enabled()) {
      dialog.showMessageBox(parent, { type: 'info', message: 'Für diese Edition gibt es keine Update-Prüfung.' });
      return;
    }
    try {
      if (await check()) await offer(parent);
      else dialog.showMessageBox(parent, { type: 'info', message: 'Markdowner ist auf dem neuesten Stand.', detail: `Version ${app.getVersion()}` });
    } catch (err) {
      dialog.showMessageBox(parent, { type: 'warning', message: 'Die Update-Prüfung ist fehlgeschlagen.', detail: err.message });
    }
  }

  async function start() {
    await loadSettings();
    if (!enabled()) return;
    // Every start checks (shortly after, so it doesn't slow down opening), then every 6 h
    // while the app runs. One request per start stays far below GitHub's rate limit.
    setTimeout(autoCheck, FIRST_CHECK_DELAY);
    timer = setInterval(autoCheck, CHECK_INTERVAL);
  }

  return {
    start,
    enabled,
    checkManually,
    offer: (win) => offer(win || BrowserWindow.getFocusedWindow()),
    download: (win) => download(win || BrowserWindow.getFocusedWindow()),
    skip: () => {
      if (available) settings.skipVersion = available.version;
      saveSettings().catch(() => {});
    },
    getSettings: () => ({ autoCheck: settings.autoCheck, enabled: enabled() }),
    setAutoCheck: async (on) => {
      settings.autoCheck = !!on;
      await saveSettings();
      if (on) autoCheck();
    },
    stop: () => clearInterval(timer),
    _test: { isNewer, parseVersion, check, autoCheck: () => autoCheck() },
  };
}

module.exports = { createUpdater, isNewer, markdownToPlainText };
