const { app, BrowserWindow, Menu, dialog, ipcMain, shell, session } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');

const isMac = process.platform === 'darwin';

// ---------- edition ----------
// The Community Edition is everything in src/ except src/pro/, which holds the extended
// edition's additions and is never published (.community-ignore). If src/pro/main.js
// exists, it may override edition fields and hook into the app.
const PRO_MAIN = path.join(__dirname, 'pro', 'main.js');
const pro = fsSync.existsSync(PRO_MAIN) ? require(PRO_MAIN) : null;
const EDITION = { ...require('./edition.json'), ...((pro && pro.edition) || {}) };
const { createUpdater } = require('./updater');
let updater = null;
const MD_EXT = /\.(md|markdown|mdown|mkd|txt)$/i;
const MD_FILTERS = [
  { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt'] },
  { name: 'Alle Dateien', extensions: ['*'] },
];

/** Per-window state reported by the renderer: { path, dirty, empty } (path: see windowDocs) */
const windowState = new Map();

// ---------- trusted file access ----------
// The page shows untrusted documents, so the main process never takes a file path from it
// at face value: it remembers itself which document each window has open (set only when
// main opened it, saved it via a dialog or restored its own draft) and which folders the
// window may list (the document's folder and folders picked in a dialog).
const windowDocs = new Map(); // window id -> absolute path | null
const allowedRoots = new Map(); // window id -> Set of absolute folders

function allowRoot(win, dir) {
  if (!allowedRoots.has(win.id)) allowedRoots.set(win.id, new Set());
  allowedRoots.get(win.id).add(path.resolve(dir));
}

function setWindowDoc(win, filePath) {
  windowDocs.set(win.id, filePath ? path.resolve(filePath) : null);
  if (filePath) allowRoot(win, path.dirname(filePath));
}

function isAllowedDir(win, dir) {
  const target = path.resolve(dir);
  for (const root of allowedRoots.get(win.id) || []) {
    if (target === root || target.startsWith(root + path.sep)) return true;
  }
  return false;
}

/** Only existing Markdown/text files may be opened (and so read into a window). */
function isOpenableFile(filePath) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !MD_EXT.test(filePath)) return false;
  try {
    return fsSync.statSync(filePath).isFile();
  } catch {
    return false;
  }
}
/** Per-window file watcher: { path, watcher, timer } */
const watchers = new Map();
const pendingOpen = [];

// ---------- crash recovery ----------
const SESSION_ID = Date.now().toString(36);
const draftsDir = () => path.join(app.getPath('userData'), 'drafts');
const draftFile = (winId) => path.join(draftsDir(), `${SESSION_ID}-${winId}.json`);

async function writeDraft(winId, draft) {
  const file = draftFile(winId);
  if (!draft) {
    await fs.rm(file, { force: true });
    return;
  }
  await fs.mkdir(draftsDir(), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ ...draft, savedAt: Date.now() }), 'utf8');
}

/** Drafts left behind by a previous run that ended without closing its windows (crash, kill). */
async function takeOrphanedDrafts() {
  let files = [];
  try {
    files = await fs.readdir(draftsDir());
  } catch {
    return [];
  }
  const drafts = [];
  for (const name of files) {
    if (!name.endsWith('.json') || name.startsWith(`${SESSION_ID}-`)) continue;
    const file = path.join(draftsDir(), name);
    try {
      drafts.push(JSON.parse(await fs.readFile(file, 'utf8')));
    } catch { /* unreadable draft: drop it */ }
    await fs.rm(file, { force: true });
  }
  return drafts;
}

// ---------- help and other built-in documents ----------
const HELP_DIR = path.join(__dirname, 'help');
const firstRunFlag = () => path.join(app.getPath('userData'), 'first-run-done');
const BUILTIN_DOCS = {
  help: { file: 'Hilfe.md', title: 'Markdowner-Hilfe' },
  licenses: { file: 'Lizenzen.md', title: 'Lizenzen und Hinweise' },
};
const builtinWins = new Map(); // kind -> BrowserWindow
let helpWin = null; // the help window (kept for the "help → normal document" check)

/** Opens a built-in document in Lesen mode, or brings its open window to the front. */
function openBuiltin(kind) {
  const open = builtinWins.get(kind);
  if (open && !open.isDestroyed()) {
    if (open.isMinimized()) open.restore();
    open.focus();
    return open;
  }
  const win = createWindow(null, { help: kind });
  builtinWins.set(kind, win);
  if (kind === 'help') helpWin = win;
  win.on('closed', () => {
    if (builtinWins.get(kind) === win) builtinWins.delete(kind);
    if (helpWin === win) helpWin = null;
  });
  return win;
}
const openHelp = () => openBuiltin('help');

async function isFirstRun() {
  try {
    await fs.access(firstRunFlag());
    return false;
  } catch {
    return true;
  }
}

// ---------- spell checking ----------
// macOS's own spell checker: languages and learned words come from the system
// (Systemeinstellungen → Tastatur → Textkorrektur). Chromium's checker stays on for the
// editors' word lookups, but the editors mark misspellings themselves (spelling.js), so
// that text already in the document is checked and abbreviations like "bzw." work.
// prefs.spellcheck switches that live marking on/off.
const prefsFile = () => path.join(app.getPath('userData'), 'preferences.json');
let prefs = { spellcheck: true };

function loadPrefs() {
  try { prefs = { ...prefs, ...JSON.parse(fsSync.readFileSync(prefsFile(), 'utf8')) }; } catch { /* defaults */ }
}
function savePrefs() {
  fs.mkdir(path.dirname(prefsFile()), { recursive: true })
    .then(() => fs.writeFile(prefsFile(), JSON.stringify(prefs, null, 2), 'utf8'))
    .catch(() => {});
}
function setSpellcheck(on) {
  prefs.spellcheck = !!on;
  savePrefs();
  buildMenu();
  BrowserWindow.getAllWindows().forEach((w) => sendCommand('spell-live', prefs.spellcheck, w));
}
ipcMain.handle('spell-live', () => prefs.spellcheck);

/**
 * Spelling of the word under a right-click. Chromium reports a misspelling only for words it
 * marked itself (plain text fields); in the editors, ask the system spell checker about the
 * word macOS selected on right-click.
 */
async function spellingAt(wc, params) {
  if (params.misspelledWord) {
    return { word: params.misspelledWord, suggestions: params.dictionarySuggestions, marked: true };
  }
  const word = (params.selectionText || '').trim();
  if (!params.isEditable || !/^\p{L}[\p{L}\p{M}'’-]{0,60}$/u.test(word)) return null;
  try {
    const info = await wc.executeJavaScript(`window.api.spellInfo(${JSON.stringify(word)})`);
    if (info && info.misspelled) return { word, suggestions: info.suggestions || [], marked: false };
  } catch { /* page not ready */ }
  return null;
}

/** Right-click menu: spelling suggestions, then the usual editing commands. */
async function showContextMenu(win, params) {
  const wc = win.webContents;
  const items = [];
  const spelling = await spellingAt(wc, params);
  if (win.isDestroyed()) return;
  if (spelling) {
    // A marked word is replaced via the marker; otherwise the right-click selected the word.
    const replace = (s) => (spelling.marked ? wc.replaceMisspelling(s) : wc.insertText(s));
    if (spelling.suggestions.length) {
      items.push(...spelling.suggestions.slice(0, 6).map((s) => ({ label: s, click: () => replace(s) })));
    } else {
      items.push({ label: 'Keine Vorschläge', enabled: false });
    }
    items.push(
      { type: 'separator' },
      {
        label: 'Wort lernen',
        click: () => {
          wc.session.addWordToSpellCheckerDictionary(spelling.word);
          sendCommand('spell-forget', spelling.word, win);
        },
      },
      ...(spelling.marked ? [] : [{ label: 'Ignorieren', click: () => sendCommand('spell-ignore', spelling.word, win) }]),
      { type: 'separator' },
    );
  }
  if (params.isEditable) {
    items.push(
      { role: 'cut', label: 'Ausschneiden', enabled: params.editFlags.canCut },
      { role: 'copy', label: 'Kopieren', enabled: params.editFlags.canCopy },
      { role: 'paste', label: 'Einsetzen', enabled: params.editFlags.canPaste },
      { type: 'separator' },
      { role: 'selectAll', label: 'Alles auswählen' },
      { type: 'separator' },
      { label: 'Rechtschreibung beim Schreiben prüfen', type: 'checkbox', checked: prefs.spellcheck, click: (item) => setSpellcheck(item.checked) },
    );
  } else if (params.selectionText && params.selectionText.trim()) {
    items.push({ role: 'copy', label: 'Kopieren' });
  }
  if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
}

// ---------- windows ----------
function createWindow(filePath, { restore, help, anchor } = {}) {
  const win = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 560,
    minHeight: 380,
    title: 'Markdowner',
    titleBarStyle: isMac ? 'hiddenInset' : 'default',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  windowState.set(win.id, { path: null, dirty: false, empty: true });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  win.once('ready-to-show', () => win.show());
  win.webContents.once('did-finish-load', async () => {
    if (restore) {
      let diskContent = null;
      if (restore.path) {
        try { diskContent = await fs.readFile(restore.path, 'utf8'); } catch { /* gone */ }
      }
      setWindowDoc(win, restore.path || null);
      win.webContents.send('restore-draft', { ...restore, diskContent });
    } else if (help) {
      setWindowDoc(win, null);
      try {
        const doc = BUILTIN_DOCS[help] || BUILTIN_DOCS.help;
        const content = await fs.readFile(path.join(HELP_DIR, doc.file), 'utf8');
        win.webContents.send('file-opened', { path: null, content, help: true, helpTitle: doc.title, baseDir: HELP_DIR });
      } catch (err) {
        dialog.showErrorBox('Hilfe konnte nicht geöffnet werden', err.message);
      }
    } else if (filePath) {
      openFileInWindow(win, filePath, anchor);
    }
  });

  // Links in the document must never navigate the app window.
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
  });
  win.webContents.on('context-menu', (_e, params) => showContextMenu(win, params));
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  win.on('focus', () => {
    // Catch changes a watcher may have missed (network drives, sleep).
    const w = watchers.get(win.id);
    if (w) checkFile(win, w.path);
  });

  win.on('close', (e) => {
    const state = windowState.get(win.id);
    if (!state || !state.dirty) return;
    e.preventDefault();
    const name = state.path ? path.basename(state.path) : 'Unbenannt';
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      buttons: ['Speichern', 'Nicht speichern', 'Abbrechen'],
      defaultId: 0,
      cancelId: 2,
      message: `Änderungen an „${name}“ speichern?`,
      detail: 'Ungespeicherte Änderungen gehen sonst verloren.',
    });
    if (choice === 0) {
      win.webContents.send('command', 'save-and-close');
    } else if (choice === 1) {
      state.dirty = false;
      win.destroy();
    }
  });

  const id = win.id;
  win.on('closed', () => {
    windowState.delete(id);
    windowDocs.delete(id);
    allowedRoots.delete(id);
    unwatch(id);
    writeDraft(id, null).catch(() => {});
  });
  return win;
}

async function openFileInWindow(win, filePath, anchor = null) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    setWindowDoc(win, filePath);
    win.webContents.send('file-opened', { path: filePath, content, anchor });
    app.addRecentDocument(filePath);
  } catch (err) {
    dialog.showErrorBox('Datei konnte nicht geöffnet werden', `${filePath}\n\n${err.message}`);
  }
}

/**
 * Open a file. Focuses a window that already shows it; otherwise reuses the given/focused
 * window when it may be replaced (clean, and either `replace` or an untouched empty document).
 */
function openPath(filePath, { replace = false, fromWin = null, anchor = null } = {}) {
  if (!isOpenableFile(filePath)) {
    dialog.showErrorBox('Datei kann nicht geöffnet werden', `${filePath}\n\nMarkdowner öffnet nur vorhandene Markdown- und Textdateien.`);
    return;
  }
  filePath = path.resolve(filePath);
  if (typeof anchor !== 'string') anchor = null;
  for (const w of BrowserWindow.getAllWindows()) {
    const s = windowState.get(w.id);
    if (s && s.path === filePath) {
      w.focus();
      if (anchor) w.webContents.send('reveal-anchor', anchor);
      return;
    }
  }
  const win = fromWin || BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  const state = win && windowState.get(win.id);
  const reusable = state && !state.dirty && (replace || (!state.path && state.empty));
  if (win && reusable) {
    openFileInWindow(win, filePath, anchor);
    win.focus();
  } else {
    createWindow(filePath, { anchor });
  }
}

async function showOpenDialog() {
  const parent = BrowserWindow.getFocusedWindow();
  const result = await dialog.showOpenDialog(parent, {
    properties: ['openFile', 'multiSelections'],
    filters: MD_FILTERS,
  });
  if (!result.canceled) result.filePaths.forEach((p) => openPath(p));
}

// ---------- watching the open file for external changes ----------
function unwatch(winId) {
  const w = watchers.get(winId);
  if (!w) return;
  clearTimeout(w.timer);
  try { w.watcher.close(); } catch { /* ignore */ }
  watchers.delete(winId);
}

function watchFile(win, filePath) {
  const current = watchers.get(win.id);
  if (current && current.path === filePath) return;
  unwatch(win.id);
  if (!filePath) return;
  const name = path.basename(filePath);
  const entry = { path: filePath, watcher: null, timer: null };
  try {
    // Watch the folder, not the file: editors often save by writing a temp file and renaming it.
    entry.watcher = fsSync.watch(path.dirname(filePath), (_evt, changed) => {
      if (changed && changed !== name) return;
      clearTimeout(entry.timer);
      entry.timer = setTimeout(() => checkFile(win, filePath), 250);
    });
  } catch {
    return;
  }
  watchers.set(win.id, entry);
}

async function checkFile(win, filePath) {
  if (win.isDestroyed()) return;
  try {
    const content = await fs.readFile(filePath, 'utf8');
    if (!win.isDestroyed()) win.webContents.send('file-changed', { path: filePath, content });
  } catch (err) {
    if (err.code === 'ENOENT' && !win.isDestroyed()) win.webContents.send('file-missing', { path: filePath });
  }
}

// ---------- printing / PDF ----------
// The document is rendered to self-contained HTML by the renderer (diagrams and math
// already turned into SVG/HTML), so the offscreen window runs without JavaScript.
async function renderOffscreen(html) {
  const tmp = path.join(app.getPath('temp'), `markdowner-print-${Date.now()}.html`);
  await fs.writeFile(tmp, html, 'utf8');
  const win = new BrowserWindow({
    show: false,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true },
  });
  await win.loadFile(tmp);
  return { win, cleanup: () => { win.destroy(); fs.rm(tmp, { force: true }).catch(() => {}); } };
}

// ---------- menu ----------
/** Send a command to the window the menu item was used in (fallback: the focused one). */
function sendCommand(cmd, arg, win) {
  const target = win && !win.isDestroyed() ? win : BrowserWindow.getFocusedWindow();
  if (target) target.webContents.send('command', cmd, arg);
}

function buildMenu() {
  const settingsItem = { label: 'Einstellungen …', accelerator: 'CmdOrCtrl+,', click: (_item, win) => sendCommand('settings', undefined, win) };
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about', label: 'Über Markdowner' },
            ...(updater && updater.enabled()
              ? [{ label: 'Nach Updates suchen …', click: (_item, win) => updater.checkManually(win) }]
              : []),
            { type: 'separator' },
            settingsItem,
            { type: 'separator' },
            { role: 'services', label: 'Dienste' },
            { type: 'separator' },
            { role: 'hide', label: 'Markdowner ausblenden' },
            { role: 'hideOthers', label: 'Andere ausblenden' },
            { role: 'unhide', label: 'Alle einblenden' },
            { type: 'separator' },
            { role: 'quit', label: 'Markdowner beenden' },
          ],
        }]
      : []),
    {
      label: 'Ablage',
      submenu: [
        { label: 'Neu', accelerator: 'CmdOrCtrl+N', click: () => createWindow() },
        { label: 'Neue Datei im Ordner …', accelerator: 'CmdOrCtrl+Alt+N', click: (_item, win) => sendCommand('new-file-here', undefined, win) },
        { label: 'Öffnen …', accelerator: 'CmdOrCtrl+O', click: showOpenDialog },
        ...(isMac ? [{ role: 'recentDocuments', label: 'Zuletzt benutzt', submenu: [{ role: 'clearRecentDocuments', label: 'Liste löschen' }] }] : []),
        { type: 'separator' },
        { label: 'Speichern', accelerator: 'CmdOrCtrl+S', click: (_item, win) => sendCommand('save', undefined, win) },
        { label: 'Speichern unter …', accelerator: 'CmdOrCtrl+Shift+S', click: (_item, win) => sendCommand('save-as', undefined, win) },
        { type: 'separator' },
        { label: 'Als HTML exportieren …', accelerator: 'CmdOrCtrl+E', click: (_item, win) => sendCommand('export-html', undefined, win) },
        { label: 'Als PDF exportieren …', accelerator: 'CmdOrCtrl+Shift+E', click: (_item, win) => sendCommand('export-pdf', undefined, win) },
        { label: 'Drucken …', accelerator: 'CmdOrCtrl+P', click: (_item, win) => sendCommand('print', undefined, win) },
        { type: 'separator' },
        ...(isMac ? [] : [settingsItem, { type: 'separator' }]),
        isMac ? { role: 'close', label: 'Fenster schließen' } : { role: 'quit', label: 'Beenden' },
      ],
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { role: 'undo', label: 'Widerrufen' },
        { role: 'redo', label: 'Wiederholen' },
        { type: 'separator' },
        { role: 'cut', label: 'Ausschneiden' },
        { role: 'copy', label: 'Kopieren' },
        { role: 'paste', label: 'Einsetzen' },
        { role: 'selectAll', label: 'Alles auswählen' },
        { type: 'separator' },
        { label: 'Suchen …', accelerator: 'CmdOrCtrl+F', click: (_item, win) => sendCommand('find', undefined, win) },
        { label: 'Suchen und Ersetzen …', accelerator: 'CmdOrCtrl+Alt+F', click: (_item, win) => sendCommand('replace', undefined, win) },
        { label: 'Weitersuchen', accelerator: 'CmdOrCtrl+G', click: (_item, win) => sendCommand('find-next', undefined, win) },
        { label: 'Rückwärts suchen', accelerator: 'CmdOrCtrl+Shift+G', click: (_item, win) => sendCommand('find-prev', undefined, win) },
        { type: 'separator' },
        {
          label: 'Rechtschreibung',
          submenu: [
            { label: prefs.spellcheck ? 'Nächster Fehler' : 'Dokument prüfen', accelerator: 'CmdOrCtrl+;', click: (_item, win) => sendCommand('spell-check', undefined, win) },
            { label: 'Markierungen ausblenden', enabled: !prefs.spellcheck, click: (_item, win) => sendCommand('spell-clear', undefined, win) },
            { type: 'separator' },
            { label: 'Beim Schreiben prüfen', type: 'checkbox', checked: prefs.spellcheck, click: (item) => setSpellcheck(item.checked) },
          ],
        },
      ],
    },
    {
      label: 'Darstellung',
      submenu: [
        { label: 'Raw (Markdown-Quelltext)', accelerator: 'CmdOrCtrl+1', click: (_item, win) => sendCommand('mode', 'raw', win) },
        { label: 'Split (Quelltext + Gerendert)', accelerator: 'CmdOrCtrl+2', click: (_item, win) => sendCommand('mode', 'split', win) },
        { label: 'Gerendert bearbeiten (WYSIWYG)', accelerator: 'CmdOrCtrl+3', click: (_item, win) => sendCommand('mode', 'wysiwyg', win) },
        { label: 'Lesen (nur Ansicht)', accelerator: 'CmdOrCtrl+4', click: (_item, win) => sendCommand('mode', 'view', win) },
        { type: 'separator' },
        { label: 'Seitenleiste ein/aus', accelerator: isMac ? 'Ctrl+Cmd+S' : 'Ctrl+Shift+B', click: (_item, win) => sendCommand('toggle-sidebar', undefined, win) },
        { label: 'Gliederung', accelerator: 'CmdOrCtrl+Shift+O', click: (_item, win) => sendCommand('sidebar', 'outline', win) },
        { label: 'Dateien', accelerator: 'CmdOrCtrl+Shift+D', click: (_item, win) => sendCommand('sidebar', 'files', win) },
        { label: 'Formatierungsleiste ein/aus', accelerator: 'CmdOrCtrl+Shift+T', click: (_item, win) => sendCommand('toggle-toolbar', undefined, win) },
        { label: 'Split: Scrollen koppeln ein/aus', click: (_item, win) => sendCommand('toggle-scroll-sync', undefined, win) },
        { type: 'separator' },
        { label: 'Text breiter', accelerator: 'CmdOrCtrl+Alt+Plus', click: (_item, win) => sendCommand('text-wider', undefined, win) },
        { label: 'Text schmaler', accelerator: 'CmdOrCtrl+Alt+-', click: (_item, win) => sendCommand('text-narrower', undefined, win) },
        { type: 'separator' },
        { role: 'resetZoom', label: 'Originalgröße' },
        { role: 'zoomIn', label: 'Vergrößern' },
        { role: 'zoomOut', label: 'Verkleinern' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' },
        { role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' },
      ],
    },
    { role: 'windowMenu', label: 'Fenster' },
    {
      role: 'help',
      label: 'Hilfe',
      submenu: [
        { id: 'open-help', label: 'Markdowner-Hilfe', accelerator: 'CmdOrCtrl+?', click: () => openHelp() },
        { label: 'Lizenzen und Hinweise', click: () => openBuiltin('licenses') },
        ...(EDITION.homepage ? [{ type: 'separator' }, { label: `${EDITION.shortName} auf GitHub`, click: () => shell.openExternal(EDITION.homepage) }] : []),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- IPC ----------
const winOf = (e) => BrowserWindow.fromWebContents(e.sender);

ipcMain.handle('save-file', async (e, { path: filePath, content, saveAs, defaultName }) => {
  const win = winOf(e);
  if (!win || typeof content !== 'string') return null;
  // Write without asking only to the document this window opened; any other path goes
  // through the save dialog, so a page can never pick an arbitrary file to overwrite.
  const known = windowDocs.get(win.id) || null;
  let target = !saveAs && known && typeof filePath === 'string' && path.resolve(filePath) === known ? known : null;
  if (!target) {
    const suggested = typeof defaultName === 'string' ? path.basename(defaultName) : 'Unbenannt.md';
    const result = await dialog.showSaveDialog(win, {
      defaultPath: known || suggested,
      filters: MD_FILTERS,
    });
    if (result.canceled || !result.filePath) return null;
    target = result.filePath;
  }
  await fs.writeFile(target, content, 'utf8');
  setWindowDoc(win, target);
  app.addRecentDocument(target);
  return target;
});

ipcMain.handle('export-html', async (e, { defaultName, html }) => {
  if (typeof html !== 'string') return null;
  const result = await dialog.showSaveDialog(winOf(e), {
    defaultPath: path.basename(String(defaultName || 'Export.html')),
    filters: [{ name: 'HTML', extensions: ['html'] }],
  });
  if (result.canceled || !result.filePath) return null;
  await fs.writeFile(result.filePath, html, 'utf8');
  return result.filePath;
});

ipcMain.handle('export-pdf', async (e, { defaultName, html }) => {
  if (typeof html !== 'string') return null;
  const result = await dialog.showSaveDialog(winOf(e), {
    defaultPath: path.basename(String(defaultName || 'Export.pdf')),
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return null;
  const { win, cleanup } = await renderOffscreen(html);
  try {
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { marginType: 'custom', top: 0.6, bottom: 0.6, left: 0.6, right: 0.6 },
    });
    await fs.writeFile(result.filePath, pdf);
    return result.filePath;
  } finally {
    cleanup();
  }
});

ipcMain.handle('print', async (_e, { html }) => {
  const { win, cleanup } = await renderOffscreen(html);
  return new Promise((resolve) => {
    win.webContents.print({ printBackground: true }, (ok, reason) => {
      cleanup();
      resolve(ok ? true : reason);
    });
  });
});

const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif' };

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp', 'tif', 'tiff', 'heic']);
const MAX_IMAGE_BYTES = 50 * 1024 * 1024;

ipcMain.handle('save-image', async (e, { name, type, data }) => {
  // The folder comes from the window's own document, never from the page.
  const win = winOf(e);
  const docPath = win && windowDocs.get(win.id);
  if (!docPath) throw new Error('Das Dokument ist noch nicht gespeichert.');
  if (!(data instanceof ArrayBuffer || ArrayBuffer.isView(data)) || data.byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Ungültige oder zu große Bilddatei.');
  }
  const dir = path.join(path.dirname(docPath), 'images');
  await fs.mkdir(dir, { recursive: true });
  const parsed = path.parse(path.basename(String(name || '')));
  const nameExt = (parsed.ext || '').slice(1).toLowerCase();
  const ext = IMAGE_EXTENSIONS.has(nameExt) ? nameExt : IMAGE_EXT[type] || 'png';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const generic = !parsed.name || /^image$/i.test(parsed.name);
  const base = (generic ? `bild-${stamp}` : parsed.name)
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/^-+|-+$/g, '') || `bild-${stamp}`;
  let file = `${base}.${ext}`;
  for (let i = 1; fsSync.existsSync(path.join(dir, file)); i++) file = `${base}-${i}.${ext}`;
  await fs.writeFile(path.join(dir, file), Buffer.from(data));
  return `images/${file}`;
});

ipcMain.handle('list-dir', async (e, dir) => {
  const win = winOf(e);
  if (!win || typeof dir !== 'string' || !isAllowedDir(win, dir)) {
    throw new Error('Dieser Ordner ist für das Fenster nicht freigegeben.');
  }
  const entries = await fs.readdir(dir, { withFileTypes: true });
  return entries
    .filter((d) => !d.name.startsWith('.') && d.name !== 'node_modules')
    .filter((d) => d.isDirectory() || MD_EXT.test(d.name))
    .map((d) => ({ name: d.name, path: path.join(dir, d.name), isDir: d.isDirectory() }))
    .sort((a, b) => (a.isDir === b.isDir ? a.name.localeCompare(b.name, 'de', { numeric: true }) : a.isDir ? -1 : 1));
});

// A new Markdown file in a folder the window may list (Dateien → +). The name may contain
// subfolders ("notizen/idee"); ".md" is added when it has no Markdown/text extension.
// Never overwrites: an existing file is an error.
ipcMain.handle('create-file', async (e, dir, name) => {
  const win = winOf(e);
  if (!win || typeof dir !== 'string' || !isAllowedDir(win, dir)) {
    throw new Error('Dieser Ordner ist für das Fenster nicht freigegeben.');
  }
  const parts = String(name || '').normalize('NFC').split(/[\\/]/).map((p) => p.trim()).filter(Boolean);
  if (!parts.length || parts.some((p) => p.startsWith('.') || /[\0:]/.test(p) || p.length > 255)) {
    throw new Error('Ungültiger Dateiname.');
  }
  if (!MD_EXT.test(parts[parts.length - 1])) parts[parts.length - 1] += '.md';
  const file = path.resolve(dir, ...parts);
  if (!isAllowedDir(win, path.dirname(file))) throw new Error('Ungültiger Dateiname.');
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.writeFile(file, '', { flag: 'wx' });
  } catch (err) {
    if (err.code === 'EEXIST') throw new Error(`„${parts[parts.length - 1]}“ gibt es dort schon.`);
    throw err;
  }
  return file;
});

// Accelerators of the app's own menu items, so the renderer can keep them away from the editor.
ipcMain.handle('edition-info', () => ({
  id: EDITION.id,
  name: EDITION.name,
  shortName: EDITION.shortName,
  version: app.getVersion(),
  hasProRenderer: fsSync.existsSync(path.join(__dirname, 'pro', 'renderer.js')),
}));

ipcMain.handle('updater-settings', () => (updater ? updater.getSettings() : { enabled: false, autoCheck: false }));
ipcMain.handle('updater-set-auto', (_e, on) => updater && updater.setAutoCheck(!!on));
ipcMain.on('updater-action', (e, action) => {
  if (!updater) return;
  const win = winOf(e);
  if (action === 'offer') updater.offer(win);
  else if (action === 'download') updater.download(win);
  else if (action === 'skip') updater.skip();
});

ipcMain.handle('app-shortcuts', () => {
  const found = [];
  const walk = (items) => items.forEach((item) => {
    if (item.accelerator && !item.role) found.push(item.accelerator);
    if (item.submenu) walk(item.submenu.items);
  });
  const menu = Menu.getApplicationMenu();
  if (menu) walk(menu.items);
  return found;
});

// The renderer caught one of the menu shortcuts (so the editor can't swallow it): run the item.
ipcMain.on('menu-shortcut', (e, accelerator) => {
  const menu = Menu.getApplicationMenu();
  if (!menu || typeof accelerator !== 'string') return;
  let found = null;
  const walk = (items) => items.forEach((item) => {
    if (!found && item.accelerator === accelerator && !item.role && item.enabled) found = item;
    if (item.submenu) walk(item.submenu.items);
  });
  walk(menu.items);
  if (found) found.click(undefined, winOf(e), undefined);
});

// Links from documents: only web and mail links leave the app.
ipcMain.handle('open-external', async (_e, url) => {
  if (typeof url !== 'string' || !/^(https?:|mailto:)/i.test(url)) return false;
  await shell.openExternal(url);
  return true;
});

// Linked local files that are not Markdown are only shown in the Finder, never opened:
// a document must not be able to start programs.
ipcMain.handle('reveal-file', async (_e, filePath) => {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath) || !fsSync.existsSync(filePath)) return false;
  shell.showItemInFolder(filePath);
  return true;
});

ipcMain.handle('choose-markdown-file', async (e, defaultDir) => {
  const result = await dialog.showOpenDialog(winOf(e), {
    defaultPath: defaultDir || undefined,
    properties: ['openFile'],
    filters: MD_FILTERS,
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.handle('choose-folder', async (e) => {
  const win = winOf(e);
  const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (result.canceled || !result.filePaths[0]) return null;
  allowRoot(win, result.filePaths[0]); // picked by the user: may be listed from now on
  return result.filePaths[0];
});

ipcMain.on('state', (e, state) => {
  const win = winOf(e);
  if (!win) return;
  const previous = windowState.get(win.id);
  // The path is main's own record; whatever the page claims is ignored (it would otherwise
  // let a page point the file watcher, and so a read, at any file).
  const trustedPath = windowDocs.get(win.id) || null;
  state = { dirty: !!state.dirty, empty: !!state.empty, help: !!state.help, title: typeof state.title === 'string' ? state.title.slice(0, 200) : undefined, path: trustedPath };
  windowState.set(win.id, state);
  watchFile(win, trustedPath);
  // The help window turned into a normal document (e.g. "Speichern unter", file from the sidebar).
  // Only a change from help to non-help counts: before the help text arrives the window reports help: false.
  if (previous && previous.help && !state.help) {
    if (win === helpWin) helpWin = null;
    for (const [kind, w] of builtinWins) if (w === win) builtinWins.delete(kind);
  }
  const name = state.title || (state.path ? path.basename(state.path) : 'Unbenannt');
  win.setTitle(`${state.dirty ? '• ' : ''}${name} — Markdowner`);
  if (isMac) {
    win.setDocumentEdited(state.dirty);
    win.setRepresentedFilename(state.path || '');
  }
});

ipcMain.on('draft', (e, draft) => {
  const win = winOf(e);
  if (!win) return;
  // The path stored with a draft is the trusted one: a restored draft may later be saved
  // without a dialog, so it must never point anywhere the page chose.
  const safe = draft && typeof draft.content === 'string'
    ? { content: draft.content, mode: typeof draft.mode === 'string' ? draft.mode : undefined, path: windowDocs.get(win.id) || null }
    : null;
  writeDraft(win.id, safe).catch(() => {});
});

ipcMain.on('open-path', (e, filePath, opts = {}) => openPath(filePath, { ...opts, fromWin: winOf(e) }));
ipcMain.on('open-dialog', () => showOpenDialog());

ipcMain.on('close-window', (e) => {
  const win = winOf(e);
  if (!win) return;
  const s = windowState.get(win.id);
  if (s) s.dirty = false;
  win.close();
});

// ---------- App lifecycle ----------
app.on('open-file', (e, filePath) => {
  e.preventDefault();
  if (app.isReady()) openPath(filePath);
  else pendingOpen.push(filePath);
});

const argFiles = process.argv
  .slice(app.isPackaged ? 1 : 2)
  .filter((a) => !a.startsWith('-') && MD_EXT.test(a))
  .map((a) => path.resolve(a));

// Only grant what the app needs: reading installed fonts for the settings dialog.
const ALLOWED_PERMISSIONS = new Set(['local-fonts', 'clipboard-sanitized-write', 'fullscreen']);

app.whenReady().then(async () => {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(ALLOWED_PERMISSIONS.has(permission));
  });
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => ALLOWED_PERMISSIONS.has(permission));
  app.setAboutPanelOptions({
    applicationName: 'Markdowner',
    applicationVersion: app.getVersion(),
    version: EDITION.shortName,
    copyright: `${EDITION.copyright}\n${EDITION.name} · Lizenz ${EDITION.license}`,
    credits: 'Lizenzen der verwendeten Bausteine: Hilfe → Lizenzen und Hinweise',
    website: EDITION.homepage || undefined,
  });
  updater = createUpdater({
    edition: EDITION,
    sendToWindows: (channel, payload) => BrowserWindow.getAllWindows().forEach((w) => {
      if (!w.isDestroyed()) w.webContents.send(channel, payload);
    }),
  });
  if (pro && typeof pro.setup === 'function') pro.setup({ app, ipcMain, edition: EDITION });
  loadPrefs();
  session.defaultSession.setSpellCheckerEnabled(true);
  buildMenu();
  updater.start().then(buildMenu).catch(() => {});
  // Packaged builds get the icon from the bundle; during development show it in the Dock too.
  if (isMac && !app.isPackaged) {
    const devIcon = path.join(__dirname, '..', 'build', 'icon.png');
    if (fsSync.existsSync(devIcon)) app.dock.setIcon(devIcon);
  }

  const drafts = await takeOrphanedDrafts();
  drafts.forEach((d) => createWindow(null, { restore: d }));
  const files = [...pendingOpen, ...argFiles].filter((f) => !drafts.some((d) => d.path === f));
  files.forEach((f) => createWindow(f));

  // First start ever: show the help (in front). It replaces the empty start window.
  const firstRun = await isFirstRun();
  if (firstRun) {
    openHelp();
    await fs.mkdir(app.getPath('userData'), { recursive: true });
    await fs.writeFile(firstRunFlag(), `${app.getVersion()}\n`, 'utf8');
  }
  if (!drafts.length && !files.length && !firstRun) createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});
