const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

function misspelled(word, dotAfter) {
  if (!webFrame.isWordMisspelled(word)) return false;
  // An abbreviation such as "bzw." is fine when its full stop follows.
  return !(dotAfter && webFrame.getWordSuggestions(word).includes(`${word}.`));
}
function charAfterSelection() {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return '';
  const r = sel.getRangeAt(0);
  return r.endContainer.nodeType === 3 ? r.endContainer.data[r.endOffset] || '' : '';
}

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, ...args) => cb(...args));

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  // Asks the system spell checker about the word selected by a right-click (Markdowner marks
  // misspellings itself, see spelling.js). A following full stop counts: Chromium checks
  // words without it, so "bzw" is unknown – but its suggestion is "bzw.".
  spellInfo: (word) => {
    const w = String(word).slice(0, 100);
    const dotAfter = charAfterSelection() === '.';
    if (!misspelled(w, dotAfter)) return { misspelled: false, suggestions: [] };
    let suggestions = webFrame.getWordSuggestions(w);
    if (dotAfter) suggestions = suggestions.map((s) => s.replace(/\.$/, ''));
    suggestions = [...new Set(suggestions)].filter((s) => s && s !== w).slice(0, 6);
    return { misspelled: true, suggestions };
  },
  // False while the system spell checker is still starting: then it calls every word right.
  spellReady: () => webFrame.isWordMisspelled('qxzjvkwq'),
  // The words of a list the system spell checker does not know (spelling.js). A word with
  // a trailing "." stands for the word followed by a full stop in the text.
  misspelledWords: (words) => (Array.isArray(words) ? words : [])
    .map((w) => String(w).slice(0, 101))
    .filter((w) => (w.endsWith('.') ? misspelled(w.slice(0, -1), true) : misspelled(w, false))),
  saveFile: (args) => ipcRenderer.invoke('save-file', args),
  exportHtml: (args) => ipcRenderer.invoke('export-html', args),
  exportPdf: (args) => ipcRenderer.invoke('export-pdf', args),
  print: (args) => ipcRenderer.invoke('print', args),
  saveImage: (args) => ipcRenderer.invoke('save-image', args),
  listDir: (dir) => ipcRenderer.invoke('list-dir', dir),
  createFile: (dir, name) => ipcRenderer.invoke('create-file', dir, name),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  chooseMarkdownFile: (defaultDir) => ipcRenderer.invoke('choose-markdown-file', defaultDir),
  getAppShortcuts: () => ipcRenderer.invoke('app-shortcuts'),
  runMenuShortcut: (accelerator) => ipcRenderer.send('menu-shortcut', accelerator),
  getSpellLive: () => ipcRenderer.invoke('spell-live'),
  getEdition: () => ipcRenderer.invoke('edition-info'),
  getUpdaterSettings: () => ipcRenderer.invoke('updater-settings'),
  setUpdaterAutoCheck: (on) => ipcRenderer.invoke('updater-set-auto', on),
  updaterAction: (action) => ipcRenderer.send('updater-action', action),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  revealFile: (p) => ipcRenderer.invoke('reveal-file', p),
  reportState: (state) => ipcRenderer.send('state', state),
  saveDraft: (draft, flush) => ipcRenderer.send('draft', draft, !!flush),
  newDoc: () => ipcRenderer.send('new-doc'),
  docClosed: (docId) => ipcRenderer.send('doc-closed', docId),
  confirmClose: (name) => ipcRenderer.invoke('confirm-close', name),
  openPath: (p, opts) => ipcRenderer.send('open-path', p, opts),
  openDialog: () => ipcRenderer.send('open-dialog'),
  closeWindow: () => ipcRenderer.send('close-window'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onFileOpened: on('file-opened'),
  onFileChanged: on('file-changed'),
  onFileMissing: on('file-missing'),
  onRestoreDocs: on('restore-docs'),
  onActivateDoc: on('activate-doc'),
  onRevealAnchor: on('reveal-anchor'),
  onUpdateAvailable: on('update-available'),
  onUpdateProgress: on('update-progress'),
  onCommand: on('command'),
});
