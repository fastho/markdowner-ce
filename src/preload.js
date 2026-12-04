const { contextBridge, ipcRenderer, webUtils, webFrame } = require('electron');

const on = (channel) => (cb) => ipcRenderer.on(channel, (_e, ...args) => cb(...args));

contextBridge.exposeInMainWorld('api', {
  platform: process.platform,
  // Asks the system spell checker about one word (for the right-click menu: Chromium marks
  // only words typed in this session, not text that was already in the document).
  spellInfo: (word) => {
    const w = String(word).slice(0, 100);
    const misspelled = webFrame.isWordMisspelled(w);
    return { misspelled, suggestions: misspelled ? webFrame.getWordSuggestions(w).slice(0, 6) : [] };
  },
  saveFile: (args) => ipcRenderer.invoke('save-file', args),
  exportHtml: (args) => ipcRenderer.invoke('export-html', args),
  exportPdf: (args) => ipcRenderer.invoke('export-pdf', args),
  print: (args) => ipcRenderer.invoke('print', args),
  saveImage: (args) => ipcRenderer.invoke('save-image', args),
  listDir: (dir) => ipcRenderer.invoke('list-dir', dir),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  chooseMarkdownFile: (defaultDir) => ipcRenderer.invoke('choose-markdown-file', defaultDir),
  getAppShortcuts: () => ipcRenderer.invoke('app-shortcuts'),
  runMenuShortcut: (accelerator) => ipcRenderer.send('menu-shortcut', accelerator),
  getEdition: () => ipcRenderer.invoke('edition-info'),
  getUpdaterSettings: () => ipcRenderer.invoke('updater-settings'),
  setUpdaterAutoCheck: (on) => ipcRenderer.invoke('updater-set-auto', on),
  updaterAction: (action) => ipcRenderer.send('updater-action', action),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  revealFile: (p) => ipcRenderer.invoke('reveal-file', p),
  reportState: (state) => ipcRenderer.send('state', state),
  saveDraft: (draft) => ipcRenderer.send('draft', draft),
  openPath: (p, opts) => ipcRenderer.send('open-path', p, opts),
  openDialog: () => ipcRenderer.send('open-dialog'),
  closeWindow: () => ipcRenderer.send('close-window'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onFileOpened: on('file-opened'),
  onFileChanged: on('file-changed'),
  onFileMissing: on('file-missing'),
  onRestoreDraft: on('restore-draft'),
  onRevealAnchor: on('reveal-anchor'),
  onUpdateAvailable: on('update-available'),
  onUpdateProgress: on('update-progress'),
  onCommand: on('command'),
});
