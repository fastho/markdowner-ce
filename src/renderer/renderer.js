/* global toastui */
(() => {
  const { Editor, codeSyntaxHighlight, Prism } = toastui;
  const api = window.api;

  const $ = (id) => document.getElementById(id);
  const editorEl = $('editor');
  const richEl = $('editor-rich');
  const viewerEl = $('viewer');

  const MODE_LABELS = {
    raw: 'Raw',
    split: 'Split',
    wysiwyg: 'Gerendert',
    view: 'Lesen',
  };
  const MD_EXT = /\.(md|markdown|mdown|mkd|txt)$/i;
  const PLUGINS = [[codeSyntaxHighlight, { highlighter: Prism }]];

  const state = {
    path: null,
    mode: localStorageGet('mode') || 'raw',
    dirty: false,
    baseline: '', // content as last loaded/saved
    suppress: 0, // >0 while we change content programmatically
    // When entering WYSIWYG we remember the exact source so that merely
    // looking at a document there does not rewrite its Markdown.
    wysiwygSource: null,
    wysiwygEdited: false,
    toolbar: localStorageGet('toolbar') !== 'off',
    scrollSync: localStorageGet('scrollSync') !== 'off', // Split: the other side scrolls along
    lastFocused: 'main', // 'main' | 'rich'
    // The built-in help: opens in Lesen mode, never counts as changed, saving makes a copy.
    isHelp: false,
    helpTitle: 'Markdowner-Hilfe',
    baseDir: null, // folder for relative images when the document has no path (help)
  };

  let editor = null; // main editor; its Markdown is the source of truth
  let rich = null; // right-hand WYSIWYG editor in split mode
  let viewer = null;

  // ---------- documents of this window ----------
  // A window holds several documents (listed in the sidebar). The one in front lives in the
  // editor and in `state`; the others keep their text and state in their record. Ids come
  // from the main process, which alone knows the documents' paths for saving.
  const docs = []; // { id, path, isHelp, helpTitle, baseDir, content, baseline, dirty, scroll, pm, external, missing }
  let activeId = null;
  const DOC_FIELDS = ['path', 'isHelp', 'helpTitle', 'baseDir', 'baseline', 'dirty'];
  const activeDoc = () => docs.find((d) => d.id === activeId) || null;

  /** Toolbar of one editor; the internal-link button needs to know its editor. */
  const toolbarFor = (getEditor) => [
    ['heading', 'bold', 'italic', 'strike'],
    ['hr', 'quote'],
    ['ul', 'ol', 'task', 'indent', 'outdent'],
    ['table', 'image', 'link', window.editing.internalLinkItem(getEditor)],
    ['code', 'codeblock'],
  ];

  // ---------- events for the other modules (search, sidebar) ----------
  const listeners = {};
  const on = (evt, cb) => { (listeners[evt] ||= []).push(cb); };
  const emit = (evt, ...args) => (listeners[evt] || []).forEach((cb) => cb(...args));
  let changeEmitTimer = null;
  const emitChange = () => {
    clearTimeout(changeEmitTimer);
    changeEmitTimer = setTimeout(() => emit('change'), 120);
  };

  // ---------- helpers ----------
  function localStorageGet(key) {
    try { return localStorage.getItem(`markdowner.${key}`); } catch { return null; }
  }
  function localStorageSet(key, value) {
    try { localStorage.setItem(`markdowner.${key}`, value); } catch { /* ignore */ }
  }
  function isDark() {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  }
  function basename(p) {
    return p ? p.split(/[\\/]/).pop() : 'Unbenannt';
  }
  function dirname(p) {
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i >= 0 ? p.slice(0, i) : p;
  }
  function silently(fn) {
    state.suppress++;
    try { return fn(); } finally {
      // Toast UI may emit change events right after the call; release on next tick.
      setTimeout(() => { state.suppress--; }, 0);
    }
  }
  // Column widths live in the tables' separator rows. Toast UI rewrites those rows when it
  // turns the WYSIWYG document into Markdown, so the widths are remembered from the source
  // and put back (see markdown-utils.js).
  let tableMemory = null;
  const rememberTableWidths = (md) => { tableMemory = window.mdUtil.widthMemory(md); };
  const withTableWidths = (md) => window.mdUtil.applyWidthMemory(md, tableMemory);

  function getMarkdown() {
    if (!editor) return '';
    const md = editor.getMarkdown();
    return editor.isWysiwygMode() ? withTableWidths(md) : md;
  }
  const normalize = (text) => text.replace(/\r\n/g, '\n');

  /**
   * The active document's text as it would be saved: untouched in WYSIWYG it keeps its
   * source. `sync` first carries pending edits of the right half over (Split).
   */
  function currentContent({ sync = false } = {}) {
    if (!editor) return '';
    if (sync && rich) { clearTimeout(syncTimer); runSync(); }
    if (editor.isWysiwygMode() && !state.wysiwygEdited && state.wysiwygSource !== null) return state.wysiwygSource;
    return getMarkdown();
  }

  /** Untitled documents are named after their first line, like in Sublime Text. */
  function untitledName(text, max = 40) {
    const line = (text.split('\n').find((l) => l.trim()) || '')
      .replace(/^\s*(#{1,6}\s+|[-*+>]\s+|\d+[.)]\s+)/, '')
      .replace(/[*_`~[\]]/g, '')
      .trim();
    if (!line) return 'Unbenannt';
    return line.length > max ? `${line.slice(0, max).trim()}…` : line;
  }

  /** What the sidebar and the window title show about a document. */
  function docInfo(d) {
    const live = d.id === activeId;
    const f = live ? state : d;
    const name = f.isHelp ? f.helpTitle : f.path ? basename(f.path) : untitledName(live ? getMarkdown() : d.content);
    return { id: d.id, name, path: f.path, dirty: f.dirty, active: live, isHelp: f.isHelp };
  }

  // Relative image paths should resolve against the document's folder.
  function updateBase() {
    let base = document.querySelector('base');
    const folder = state.path ? dirname(state.path) : state.baseDir;
    if (!folder) {
      if (base) base.remove();
      return;
    }
    if (!base) {
      base = document.createElement('base');
      document.head.prepend(base);
    }
    const dir = folder.replace(/\\/g, '/');
    base.href = encodeURI(`file://${dir.startsWith('/') ? '' : '/'}${dir}/`);
  }

  // ---------- banner (external changes, restore, errors) ----------
  const banner = $('banner');
  let bannerTimer = null;
  function showBanner(text, actions = [], { timeout = 0, tone = 'info' } = {}) {
    clearTimeout(bannerTimer);
    banner.querySelector('.banner-text').textContent = text;
    const box = banner.querySelector('.banner-actions');
    box.innerHTML = '';
    actions.forEach(({ label, primary, run }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      if (primary) b.className = 'primary';
      b.addEventListener('click', () => { hideBanner(); run && run(); });
      box.append(b);
    });
    banner.dataset.tone = tone;
    banner.hidden = false;
    if (timeout) bannerTimer = setTimeout(hideBanner, timeout);
  }
  function hideBanner() {
    clearTimeout(bannerTimer);
    banner.hidden = true;
  }

  // ---------- images: store as files next to the document ----------
  async function addImageBlobHook(blob, callback) {
    if (!state.path) {
      const ok = window.confirm('Bilder werden als Datei im Ordner „images“ neben dem Dokument abgelegt.\n\nDas Dokument muss dafür zuerst gespeichert werden. Jetzt speichern?');
      if (!ok || !(await save())) return;
    }
    try {
      const rel = await api.saveImage({
        docId: activeId,
        name: blob.name || '',
        type: blob.type,
        data: await blob.arrayBuffer(),
      });
      const name = (blob.name || '').replace(/\.[^.]+$/, '');
      const alt = !name || /^image$/i.test(name) ? 'Bild' : name;
      callback(rel, alt);
    } catch (err) {
      showBanner(`Bild konnte nicht gespeichert werden: ${err.message}`, [], { timeout: 6000, tone: 'error' });
    }
  }

  function editorOptions(el, initialEditType, getEditor) {
    return {
      el,
      height: '100%',
      initialEditType,
      previewStyle: 'tab',
      initialValue: '',
      hideModeSwitch: true,
      usageStatistics: false,
      autofocus: false,
      frontMatter: true,
      theme: isDark() ? 'dark' : 'light',
      language: 'de-DE',
      toolbarItems: toolbarFor(getEditor),
      plugins: PLUGINS,
      hooks: { addImageBlobHook },
    };
  }

  // ---------- editor lifecycle ----------
  function createEditor(initialValue) {
    if (editor) editor.destroy();
    editorEl.innerHTML = '';
    editor = new Editor({
      ...editorOptions(editorEl, state.mode === 'wysiwyg' ? 'wysiwyg' : 'markdown', () => editor),
      placeholder: 'Schreib los … oder ziehe eine Markdown-Datei hierher.',
    });
    silently(() => editor.setMarkdown(initialValue, false));
    editor.on('change', onEditorChange);
    if (state.mode === 'wysiwyg') {
      state.wysiwygSource = initialValue;
      state.wysiwygEdited = false;
    }
  }

  /** ProseMirror view behind a Toast UI editor (internal API, used for search). */
  function pmView(ed) {
    if (!ed) return null;
    const inner = ed.isWysiwygMode() ? ed.wwEditor : ed.mdEditor;
    return inner ? inner.view : null;
  }

  // ---------- split mode: source left, editable rendered view right ----------
  const leftScroller = () => editorEl.querySelector('.toastui-editor-md-container .ProseMirror');
  const mainWwScroller = () => editorEl.querySelector('.toastui-editor-ww-container .toastui-editor-contents');
  const rightScroller = () => richEl.querySelector('.toastui-editor-ww-container .toastui-editor-contents');
  const hasFocus = (el) => el.contains(document.activeElement);

  editorEl.addEventListener('focusin', () => { state.lastFocused = 'main'; });
  richEl.addEventListener('focusin', () => { state.lastFocused = 'rich'; });

  function createRich() {
    destroyRich();
    richEl.innerHTML = '';
    rich = new Editor(editorOptions(richEl, 'wysiwyg', () => rich));
    silently(() => rich.setMarkdown(getMarkdown(), false));
    rich.on('change', onRichChange);
  }

  function destroyRich() {
    clearTimeout(syncTimer);
    if (rich) { rich.destroy(); rich = null; }
    richEl.innerHTML = '';
    if (state.lastFocused === 'rich') state.lastFocused = 'main';
  }

  // Replace an editor's content without moving its scroll position.
  function setMarkdownKeepScroll(target, scroller, markdown) {
    if (target.getMarkdown() === markdown) return;
    const el = scroller();
    const top = el ? el.scrollTop : 0;
    silently(() => target.setMarkdown(markdown, false));
    const after = scroller();
    if (after) after.scrollTop = top;
  }

  let syncTimer = null;
  let syncSource = null; // 'left' | 'right'
  function scheduleSync(source) {
    syncSource = source;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(runSync, source === 'right' ? 250 : 150);
  }

  function runSync() {
    if (!rich) return;
    // Whoever has focus now wins, so a quick switch between halves never loses typing.
    let source = syncSource;
    if (hasFocus(editorEl)) source = 'left';
    else if (hasFocus(richEl)) source = 'right';
    if (source === 'right') {
      rememberTableWidths(editor.getMarkdown()); // the left (source) side knows the widths
      setMarkdownKeepScroll(editor, leftScroller, withTableWidths(rich.getMarkdown()));
      updateCount();
      emitChange();
    } else {
      setMarkdownKeepScroll(rich, rightScroller, getMarkdown());
    }
  }

  function onRichChange() {
    if (state.suppress > 0) return;
    setDirty(true);
    scheduleSync('right');
    emitChange();
  }

  // Proportional scroll sync, driven by the half under the pointer (or with focus).
  let scrollDriver = null;
  let ignoreScroll = false;
  editorEl.addEventListener('pointerenter', () => { scrollDriver = 'left'; });
  richEl.addEventListener('pointerenter', () => { scrollDriver = 'right'; });
  editorEl.addEventListener('focusin', () => { scrollDriver = 'left'; });
  richEl.addEventListener('focusin', () => { scrollDriver = 'right'; });

  function onSplitScroll(side, e) {
    if (state.mode !== 'split' || !rich || !state.scrollSync || ignoreScroll || scrollDriver !== side) return;
    const from = side === 'left' ? leftScroller() : rightScroller();
    const to = side === 'left' ? rightScroller() : leftScroller();
    if (!from || !to || e.target !== from) return;
    const range = from.scrollHeight - from.clientHeight;
    const ratio = range > 0 ? from.scrollTop / range : 0;
    ignoreScroll = true;
    to.scrollTop = ratio * (to.scrollHeight - to.clientHeight);
    requestAnimationFrame(() => { ignoreScroll = false; });
  }
  editorEl.addEventListener('scroll', (e) => onSplitScroll('left', e), true);
  richEl.addEventListener('scroll', (e) => onSplitScroll('right', e), true);

  // Switch: menu Darstellung, or the button in the status bar (visible in Split mode).
  const syncButton = $('status-sync');
  function showScrollSync() {
    syncButton.textContent = state.scrollSync ? 'Scrollen gekoppelt' : 'Scrollen getrennt';
    syncButton.setAttribute('aria-pressed', String(state.scrollSync));
    syncButton.title = state.scrollSync
      ? 'Beide Seiten scrollen gemeinsam – klicken zum Trennen'
      : 'Beide Seiten scrollen unabhängig – klicken zum Koppeln';
  }
  function setScrollSync(on, persist = true) {
    state.scrollSync = on;
    if (persist) localStorageSet('scrollSync', on ? 'on' : 'off');
    showScrollSync();
    // Line the other side up right away when coupling again.
    if (on && state.mode === 'split' && rich) {
      const from = scrollDriver === 'right' ? rightScroller() : leftScroller();
      if (from) onSplitScroll(scrollDriver === 'right' ? 'right' : 'left', { target: from });
    }
  }
  syncButton.addEventListener('click', () => setScrollSync(!state.scrollSync));
  window.addEventListener('storage', (e) => {
    if (e.key === 'markdowner.scrollSync') setScrollSync(e.newValue !== 'off', false);
  });
  showScrollSync();

  // ---------- read-only viewer ----------
  let viewerRender = 0;
  function renderViewer() {
    const token = ++viewerRender;
    const top = viewerEl.scrollTop;
    if (viewer) viewer.destroy();
    viewerEl.innerHTML = '';
    const inner = document.createElement('div');
    inner.className = 'viewer-inner';
    viewerEl.appendChild(inner);
    viewer = Editor.factory({
      el: inner,
      viewer: true,
      usageStatistics: false,
      frontMatter: true,
      plugins: PLUGINS,
      theme: isDark() ? 'dark' : 'light',
      initialValue: window.extras.prepareMarkdown(getMarkdown()),
    });
    const contents = inner.querySelector('.toastui-editor-contents');
    if (contents) window.mdUtil.addHeadingIds(contents);
    refreshTableWidths();
    viewerEl.scrollTop = top;
    window.extras.enhance(inner, { dark: isDark() }).then(() => {
      if (token === viewerRender) emit('viewer-rendered');
    });
  }

  // ---------- change tracking ----------
  let dirtyCheckTimer = null;
  function onEditorChange() {
    if (state.suppress > 0) return;
    if (editor.isWysiwygMode()) state.wysiwygEdited = true;
    setDirty(true);
    if (rich) scheduleSync('left');
    emitChange();
    clearTimeout(dirtyCheckTimer);
    dirtyCheckTimer = setTimeout(() => {
      if (editor.isMarkdownMode()) rememberTableWidths(editor.getMarkdown());
      // In raw mode the text is exact, so undoing back to the saved state clears "dirty".
      if (editor.isMarkdownMode() && !rich && getMarkdown() === state.baseline) setDirty(false);
      if (!state.path && !state.isHelp) reportState(); // its name is its first line
      updateCount();
    }, 200);
  }

  function setDirty(dirty) {
    if (state.isHelp && dirty) return; // trying things out in the help never asks to save
    if (state.dirty === dirty) return;
    state.dirty = dirty;
    if (!dirty) clearDraft();
    reportState();
  }

  function reportState() {
    document.body.classList.toggle('is-dirty', state.dirty);
    const infos = docs.map(docInfo);
    const current = infos.find((i) => i.active);
    $('doc-name').textContent = current ? current.name : 'Markdowner';
    // LRM marks keep slashes in place despite the RTL truncation trick in CSS.
    $('status-path').textContent = state.isHelp ? 'Integrierte Hilfe – Änderungen werden nicht gespeichert'
      : state.path ? `‎${state.path}‎` : 'Nicht gespeichert';
    $('status-path').title = state.path || '';
    api.reportState({
      docs: infos.map(({ id, dirty, name }) => ({ id, dirty, name })),
      active: activeId,
      help: state.isHelp,
    });
    emit('docs');
  }

  function updateCount() {
    const text = getMarkdown();
    const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
    // About 200 words per minute, a common value for reading German text on screen.
    const minutes = Math.round(words / 200);
    const reading = words === 0 ? '' : ` · ${minutes < 1 ? 'unter 1' : minutes.toLocaleString('de-DE')} Min. Lesezeit`;
    $('status-count').textContent = `${words.toLocaleString('de-DE')} Wörter · ${text.length.toLocaleString('de-DE')} Zeichen${reading}`;
  }

  // ---------- drafts: the window's documents for crash recovery and quitting ----------
  // Every few seconds main gets the list of documents, unsaved ones with their text; it
  // keeps it in a draft file that a crash or a quit leaves behind for the next start.
  let lastSession = null;
  function sessionPayload() {
    return {
      active: activeId,
      docs: docs.filter((d) => !(d.id === activeId ? state.isHelp : d.isHelp)).map((d) => {
        const live = d.id === activeId;
        const dirty = live ? state.dirty : d.dirty;
        return { id: d.id, content: dirty ? (live ? currentContent() : d.content) : undefined };
      }),
    };
  }
  setInterval(() => {
    const session = sessionPayload();
    const key = JSON.stringify(session);
    if (key === lastSession) return;
    lastSession = key;
    api.saveDraft(session);
  }, 3000);
  // Quitting: the last state of the documents, written before the window closes.
  function flushDraft() {
    lastSession = null;
    api.saveDraft(sessionPayload(), true);
  }
  function clearDraft() { lastSession = null; } // the next round writes the new state

  // ---------- modes ----------
  function setMode(mode) {
    if (!MODE_LABELS[mode]) return;
    const prev = state.mode;
    state.mode = mode;
    if (!state.isHelp) localStorageSet('mode', mode); // the help must not change the default mode

    document.body.classList.remove('mode-raw', 'mode-split', 'mode-wysiwyg', 'mode-view');
    document.body.classList.add(`mode-${mode}`);
    document.querySelectorAll('.mode-switch button').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.mode === mode));
    });
    $('status-mode').textContent = MODE_LABELS[mode];

    if (mode !== 'split') {
      destroyRich();
      richEl.hidden = true;
    }

    if (mode === 'view') {
      renderViewer();
      editorEl.hidden = true;
      viewerEl.hidden = false;
      viewerEl.focus();
      emit('mode', mode);
      return;
    }

    viewerEl.hidden = true;
    editorEl.hidden = false;
    if (viewer) { viewer.destroy(); viewer = null; }

    if (mode === 'wysiwyg') {
      if (!editor.isWysiwygMode()) {
        state.wysiwygSource = getMarkdown();
        state.wysiwygEdited = false;
        rememberTableWidths(state.wysiwygSource);
        silently(() => editor.changeMode('wysiwyg', true));
      }
    } else {
      if (editor.isWysiwygMode()) {
        silently(() => editor.changeMode('markdown', true));
        // Nothing was edited in WYSIWYG: restore the original source byte-for-byte.
        if (!state.wysiwygEdited && state.wysiwygSource !== null) {
          silently(() => editor.setMarkdown(state.wysiwygSource, false));
        } else {
          // Toast UI wrote its own separator rows while converting: put the column widths back.
          const md = editor.getMarkdown();
          const fixed = withTableWidths(md);
          if (fixed !== md) silently(() => editor.setMarkdown(fixed, false));
        }
      }
      silently(() => editor.changePreviewStyle('tab'));
      // Make sure the "Write" tab is active (the tab bar itself is hidden via CSS).
      const writeTab = editorEl.querySelector('.toastui-editor-md-tab-container .tab-item');
      if (writeTab && !writeTab.classList.contains('active')) writeTab.click();
      if (mode === 'split') {
        if (!rich) createRich();
        richEl.hidden = false;
      }
    }
    if (prev !== mode) editor.focus();
    emit('mode', mode);
  }

  function toggleToolbar() {
    state.toolbar = !state.toolbar;
    localStorageSet('toolbar', state.toolbar ? 'on' : 'off');
    document.body.classList.toggle('no-toolbar', !state.toolbar);
  }

  // ---------- documents ----------
  function captureScroll() {
    return [leftScroller(), mainWwScroller(), rightScroller(), viewerEl].map((el) => el && el.scrollTop);
  }
  function restoreScroll(tops) {
    [leftScroller(), mainWwScroller(), rightScroller(), viewerEl].forEach((el, i) => {
      if (el && tops[i] != null) el.scrollTop = tops[i];
    });
  }

  // ---------- undo history per document ----------
  // Switching documents replaces the editor's text; without care ⌘Z would bring back the
  // previous document. Each document keeps its own ProseMirror state (history, cursor) and
  // gets it back if the editor still matches; otherwise its history starts empty.
  const samePlugins = (a, b) => a.plugins.length === b.plugins.length && a.plugins.every((p, i) => p === b.plugins[i]);
  function resetHistory(view) {
    if (!view) return;
    const st = view.state;
    view.updateState(st.constructor.create({ doc: st.doc, plugins: st.plugins, selection: st.selection }));
  }
  function stashHistory() {
    const view = pmView(editor);
    return view ? { state: view.state, wysiwyg: editor.isWysiwygMode() } : null;
  }
  /** True if the document's own state (and so its cursor) came back. */
  function restoreHistory(pm) {
    const view = pmView(editor);
    if (!view) return false;
    if (pm && pm.wysiwyg === editor.isWysiwygMode() && samePlugins(pm.state, view.state) && pm.state.doc.eq(view.state.doc)) {
      view.updateState(pm.state);
      return true;
    }
    resetHistory(view);
    return false;
  }

  function loadDocument(filePath, content, { dirty = false, baseline, keepScroll = false, scroll: savedScroll = null, pm } = {}) {
    const pathChanged = filePath !== state.path;
    const scroll = keepScroll ? captureScroll() : savedScroll;
    state.path = filePath;
    updateBase();
    const text = normalize(content);
    state.baseline = baseline !== undefined ? normalize(baseline) : text;
    state.wysiwygSource = text;
    state.wysiwygEdited = false;
    rememberTableWidths(text);
    silently(() => editor.setMarkdown(text, false));
    if (rich) silently(() => rich.setMarkdown(text, false));
    // Another document came to the front (pm given, null for a new one): its own history.
    let ownCursor = false;
    if (pm !== undefined) {
      ownCursor = restoreHistory(pm);
      if (rich) resetHistory(pmView(rich));
    }
    if (state.mode === 'view') renderViewer();
    state.dirty = dirty;
    lastSession = null;
    reportState();
    updateCount();
    if (scroll) requestAnimationFrame(() => restoreScroll(scroll));
    else if (state.mode !== 'view' && !ownCursor) editor.moveCursorToStart(true);
    emit('load', { pathChanged });
    emitChange();
  }

  async function save({ saveAs = false } = {}) {
    if (rich) { clearTimeout(syncTimer); runSync(); } // flush pending split edits
    let content = getMarkdown();
    // Viewing in WYSIWYG without edits should not reformat the file on save.
    if (editor.isWysiwygMode() && !state.wysiwygEdited && state.wysiwygSource !== null) {
      content = state.wysiwygSource;
    }
    try {
      const saved = await api.saveFile({
        docId: activeId,
        content,
        saveAs: saveAs || state.isHelp,
        defaultName: state.isHelp ? `${state.helpTitle}.md`
          : !state.path ? `${untitledName(content, 60).replace(/…$/, '').replace(/[\\/:]/g, '-')}.md` : undefined,
      });
      if (!saved) return false;
      const pathChanged = saved !== state.path;
      state.path = saved;
      // A saved copy of the help is an ordinary document from now on.
      state.isHelp = false;
      state.baseDir = null;
      state.baseline = content;
      if (editor.isWysiwygMode()) {
        state.wysiwygSource = content;
        state.wysiwygEdited = false;
      }
      updateBase();
      state.dirty = false;
      clearDraft();
      reportState();
      if (pathChanged) emit('load', { pathChanged });
      return true;
    } catch (err) {
      showBanner(`Speichern fehlgeschlagen: ${err.message}`, [], { tone: 'error', timeout: 8000 });
      return false;
    }
  }

  // ---------- external changes ----------
  const docByPath = (p) => docs.find((d) => (d.id === activeId ? state.path : d.path) === p);

  /** The file of the active document changed on disk while it has unsaved changes here. */
  function askAboutExternalChange(path, text) {
    showBanner('Die Datei wurde außerhalb von Markdowner geändert. Du hast hier ungespeicherte Änderungen.', [
      { label: 'Externe Version laden', run: () => loadDocument(path, text, { keepScroll: true }) },
      {
        label: 'Meine Version behalten',
        primary: true,
        // From now on compare against the new disk state, so we don't ask again for the same change.
        run: () => { state.baseline = text; },
      },
    ], { tone: 'warn' });
  }
  function reportMissing() {
    showBanner('Die Datei wurde gelöscht oder verschoben. Speichere, um sie wiederherzustellen.', [
      { label: 'Speichern unter …', primary: true, run: () => save({ saveAs: true }) },
    ], { tone: 'warn' });
  }

  api.onFileChanged(({ path, content }) => {
    const d = docByPath(path);
    if (!d) return;
    const text = normalize(content);
    if (d.id !== activeId) {
      // In the background: a saved document simply follows the file; an unsaved one asks
      // when it comes to the front.
      if (text === d.baseline) return;
      if (!d.dirty) Object.assign(d, { content: text, baseline: text, pm: null });
      else d.external = text;
      return;
    }
    if (text === state.baseline) return; // our own save, or no real change
    if (!state.dirty) {
      loadDocument(path, text, { keepScroll: true });
      showBanner('Die Datei wurde außerhalb von Markdowner geändert und neu geladen.', [], { timeout: 4000 });
      return;
    }
    askAboutExternalChange(path, text);
  });

  api.onFileMissing(({ path }) => {
    const d = docByPath(path);
    if (!d) return;
    if (d.id !== activeId) {
      Object.assign(d, { dirty: true, missing: true });
      reportState();
      return;
    }
    setDirty(true);
    reportMissing();
  });

  // ---------- switching, opening and closing documents ----------
  function addDoc(fields) {
    const content = normalize(fields.content || '');
    const d = {
      id: fields.id,
      path: fields.path || null,
      isHelp: !!fields.isHelp,
      helpTitle: fields.helpTitle || 'Markdowner-Hilfe',
      baseDir: fields.baseDir || null,
      content,
      baseline: fields.baseline != null ? normalize(fields.baseline) : content,
      dirty: !!fields.dirty,
      scroll: null,
      pm: null,
      external: null,
      missing: false,
    };
    docs.push(d);
    if (docs.length > 1) emit('doc-added');
    return d;
  }

  /** Keeps the active document's state in its record before another one comes to the front. */
  function stash() {
    const d = activeDoc();
    if (!d) return;
    d.content = currentContent({ sync: true });
    DOC_FIELDS.forEach((k) => { d[k] = state[k]; });
    d.scroll = captureScroll();
    d.pm = stashHistory();
  }

  function activate(id) {
    const d = docs.find((x) => x.id === id);
    if (!d || id === activeId) return;
    stash();
    activeId = id;
    hideBanner();
    state.isHelp = d.isHelp;
    state.helpTitle = d.helpTitle;
    state.baseDir = d.baseDir;
    loadDocument(d.path, d.content, { dirty: d.dirty, baseline: d.baseline, scroll: d.scroll, pm: d.pm });
    // News from the background, told now that the document is in front.
    if (d.missing) { d.missing = false; reportMissing(); }
    else if (d.external !== null) { const text = d.external; d.external = null; askAboutExternalChange(d.path, text); }
  }

  function nextDoc(step) {
    if (docs.length < 2) return;
    const i = docs.findIndex((d) => d.id === activeId);
    activate(docs[(i + step + docs.length) % docs.length].id);
  }

  /** Closes a document (asking about unsaved changes); the last one closes the window. */
  async function closeDoc(id = activeId) {
    const d = docs.find((x) => x.id === id);
    if (!d) return false;
    const dirty = d.id === activeId ? state.dirty : d.dirty;
    if (dirty) {
      activate(id);
      const choice = await api.confirmClose(docInfo(d).name);
      if (choice === 2) return false;
      if (choice === 0 && !(await save())) return false;
    }
    const index = docs.indexOf(d);
    docs.splice(index, 1);
    api.docClosed(id);
    if (!docs.length) { api.closeWindow(); return true; }
    if (id === activeId) {
      activeId = null; // nothing to keep of the closed one
      activate(docs[Math.min(index, docs.length - 1)].id);
    } else {
      reportState();
    }
    return true;
  }

  /** Window closing with unsaved documents and the user chose to save them. */
  async function saveAllAndClose() {
    for (const d of [...docs]) {
      const dirty = d.id === activeId ? state.dirty : d.dirty;
      if (!dirty) continue;
      activate(d.id);
      if (!(await save())) return;
    }
    api.closeWindow();
  }

  api.onRestoreDocs(({ docs: list, active, quit, savedAt }) => {
    list.forEach((r) => addDoc({
      id: r.docId,
      path: r.path,
      content: r.content,
      baseline: r.dirty ? (r.diskContent ?? '') : r.content,
      dirty: r.dirty,
    }));
    activate(active ?? list[list.length - 1].docId);
    const unsaved = list.filter((r) => r.dirty);
    // Kept over a quit: just carry on. Only a file gone meanwhile needs a word.
    if (quit) {
      const gone = unsaved.filter((r) => r.path && r.diskContent == null).map((r) => basename(r.path));
      if (gone.length) {
        showBanner(`${gone.map((n) => `„${n}“`).join(', ')} gibt es nicht mehr – die ungespeicherten Änderungen sind noch da.`, [{ label: 'OK', primary: true }], { tone: 'warn' });
      }
      return;
    }
    if (!unsaved.length) return;
    const when = new Date(savedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
    const what = unsaved.length === 1 ? 'Ungespeicherte Änderungen' : `Ungespeicherte Änderungen an ${unsaved.length} Dokumenten`;
    showBanner(`${what} vom ${when} wurden wiederhergestellt.`, [{ label: 'OK', primary: true }]);
  });

  // ---------- export / print ----------
  function docTitle() {
    return basename(state.path).replace(MD_EXT, '');
  }
  async function standaloneHtml(target) {
    if (rich) { clearTimeout(syncTimer); runSync(); }
    return window.extras.buildStandaloneHtml(getMarkdown(), {
      title: docTitle(),
      baseDir: state.path ? dirname(state.path) : null,
      target,
      plugins: PLUGINS,
    });
  }
  async function runExport(kind) {
    try {
      if (kind === 'html') {
        await api.exportHtml({ defaultName: `${docTitle()}.html`, html: await standaloneHtml('file') });
      } else if (kind === 'pdf') {
        const html = await standaloneHtml('print');
        const file = await api.exportPdf({ defaultName: `${docTitle()}.pdf`, html });
        if (file) showBanner(`PDF gespeichert: ${basename(file)}`, [], { timeout: 4000 });
      } else if (kind === 'print') {
        const result = await api.print({ html: await standaloneHtml('print') });
        if (result !== true && result && !/cancel/i.test(result)) {
          showBanner(`Drucken fehlgeschlagen: ${result}`, [], { tone: 'error', timeout: 6000 });
        }
      }
    } catch (err) {
      showBanner(`Export fehlgeschlagen: ${err.message}`, [], { tone: 'error', timeout: 8000 });
    }
  }

  // ---------- table column widths ----------
  const widthStyle = document.createElement('style');
  widthStyle.id = 'table-widths';
  document.head.append(widthStyle);
  let widthPreview = null; // { index, ratios } while a column border is dragged

  function currentTables() {
    const tables = window.mdUtil.parseTables(getMarkdown());
    if (widthPreview && tables[widthPreview.index]) tables[widthPreview.index].ratios = widthPreview.ratios;
    return tables;
  }

  function refreshTableWidths() {
    const tables = currentTables();
    widthStyle.textContent = [
      window.mdUtil.editorWidthCss('#editor .toastui-editor-ww-container', tables),
      window.mdUtil.editorWidthCss('#editor-rich .toastui-editor-ww-container', tables),
    ].join('\n');
    const contents = viewerEl.querySelector('.toastui-editor-contents');
    if (contents && state.mode === 'view') window.mdUtil.applyColgroups(contents, tables);
  }
  on('change', refreshTableWidths);
  on('mode', refreshTableWidths);

  function previewTableWidths(index, ratios) {
    widthPreview = ratios ? { index, ratios } : null;
    refreshTableWidths();
  }

  /** Store new widths for table `index` in its separator row; ratios = null means automatic. */
  function setTableWidths(index, ratios) {
    widthPreview = null;
    if (rich) { clearTimeout(syncTimer); runSync(); }
    const dashes = ratios ? window.mdUtil.ratiosToDashes(ratios) : null;
    const next = window.mdUtil.setSeparator(getMarkdown(), index, dashes);
    if (editor.isMarkdownMode()) {
      setMarkdownKeepScroll(editor, leftScroller, next);
    } else if (state.wysiwygSource !== null
      && window.mdUtil.parseTables(state.wysiwygSource).length === window.mdUtil.parseTables(next).length) {
      // Only the widths changed: keep the untouched source in sync for "no reformatting".
      state.wysiwygSource = window.mdUtil.setSeparator(state.wysiwygSource, index, dashes);
    }
    rememberTableWidths(next);
    setDirty(true);
    emitChange();
    if (state.mode === 'view') renderViewer();
    else refreshTableWidths();
  }

  // ---------- jump to a heading (outline) ----------
  function revealHeading(index, line) {
    const scrollTo = (el) => el && el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const nthHeading = (root) => root && root.querySelectorAll('h1, h2, h3, h4, h5, h6')[index];
    if (state.mode === 'view') {
      scrollTo(nthHeading(viewerEl.querySelector('.toastui-editor-contents')));
      return;
    }
    if (editor.isWysiwygMode()) {
      scrollTo(nthHeading(mainWwScroller()));
      // Put the cursor into the heading too, so the outline marks it.
      const pos = topLevelHeadingPositions(pmView(editor))[index];
      if (pos !== undefined) {
        try { silently(() => editor.setSelection(pos + 1, pos + 1)); } catch { /* ignore */ }
      }
    } else {
      // Each source line is one block in Toast UI's Markdown editor.
      const lineEl = leftScroller()?.children[line];
      scrollTo(lineEl);
      try { silently(() => editor.setSelection([line + 1, 1], [line + 1, 1])); } catch { /* ignore */ }
    }
    if (rich) {
      ignoreScroll = true;
      scrollTo(nthHeading(rightScroller()));
      setTimeout(() => { ignoreScroll = false; }, 600);
    }
  }

  /** Document positions of the top-level headings of a ProseMirror view (WYSIWYG). */
  function topLevelHeadingPositions(view) {
    const positions = [];
    if (view) view.state.doc.forEach((node, offset) => { if (node.type.name === 'heading') positions.push(offset); });
    return positions;
  }

  // Heading lines of the source, cached while the text stays the same.
  let headingCache = { md: null, lines: [] };
  function headingLines(md) {
    if (headingCache.md !== md) headingCache = { md, lines: window.mdUtil.parseHeadings(md).map((h) => h.line) };
    return headingCache.lines;
  }

  /**
   * Index of the heading whose section holds the cursor of the main (left) editor, or in
   * Lesen mode the section at the top of the view; -1 before the first heading.
   */
  function currentHeadingIndex() {
    if (state.mode === 'view') {
      const root = viewerEl.querySelector('.toastui-editor-contents');
      if (!root) return -1;
      const box = viewerEl.getBoundingClientRect();
      const headings = [...root.querySelectorAll('h1, h2, h3, h4, h5, h6')];
      // At the very end the last headings cannot reach the top: take the last one in view.
      const atEnd = viewerEl.scrollTop + viewerEl.clientHeight >= viewerEl.scrollHeight - 2;
      const limit = atEnd ? box.bottom - 40 : box.top + Math.min(160, viewerEl.clientHeight / 3);
      let index = -1;
      headings.forEach((h, i) => { if (h.getBoundingClientRect().top <= limit) index = i; });
      return index;
    }
    if (!editor) return -1;
    if (editor.isMarkdownMode()) {
      const [[line]] = editor.getSelection(); // 1-based
      const lines = headingLines(editor.getMarkdown());
      let index = -1;
      while (index + 1 < lines.length && lines[index + 1] <= line - 1) index++;
      return index;
    }
    const view = pmView(editor);
    if (!view) return -1;
    const { from } = view.state.selection;
    return topLevelHeadingPositions(view).filter((pos) => pos < from).length - 1;
  }

  // ---------- wiring ----------
  api.onFileOpened(({ docId, path, content, help = false, helpTitle = 'Markdowner-Hilfe', baseDir = null, anchor = null }) => {
    // An untouched, empty untitled document gives way to an opened file.
    const current = activeDoc();
    if (path && current && !state.path && !state.isHelp && !state.dirty && getMarkdown().trim() === '') {
      docs.splice(docs.indexOf(current), 1);
      api.docClosed(current.id);
      activeId = null;
    }
    addDoc({ id: docId, path, content, isHelp: help, helpTitle, baseDir: help ? baseDir : null });
    activate(docId);
    if (help) setMode('view');
    if (anchor) setTimeout(() => window.editing.jumpToAnchor(anchor), 300);
  });
  api.onActivateDoc(({ docId, anchor }) => {
    activate(docId);
    if (anchor) setTimeout(() => window.editing.jumpToAnchor(anchor), activeId === docId ? 300 : 0);
  });
  api.onRevealAnchor((anchor) => window.editing.jumpToAnchor(anchor));

  // ---------- updates ----------
  api.onUpdateAvailable(({ version, current }) => {
    // Shown only in the window in front, so several open windows don't all nag.
    if (!document.hasFocus()) return;
    showBanner(`Markdowner ${version} ist verfügbar (du hast ${current}).`, [
      { label: 'Überspringen', run: () => api.updaterAction('skip') },
      { label: 'Später' },
      { label: 'Neuerungen & Download', primary: true, run: () => api.updaterAction('offer') },
    ]);
  });
  api.onUpdateProgress(({ version, percent, done, failed }) => {
    if (failed) { hideBanner(); return; }
    if (done) { showBanner(`Markdowner ${version} wurde geladen und geprüft.`, [], { timeout: 5000 }); return; }
    if (document.hasFocus()) showBanner(`Lade Markdowner ${version} … ${percent} %`);
  });

  api.onCommand(async (cmd, arg) => {
    switch (cmd) {
      case 'save': await save(); break;
      case 'save-as': await save({ saveAs: true }); break;
      case 'save-all-and-close': await saveAllAndClose(); break;
      case 'close-doc': await closeDoc(); break;
      case 'next-doc': nextDoc(arg); break;
      case 'flush-draft': flushDraft(); break;
      case 'export-html': await runExport('html'); break;
      case 'export-pdf': await runExport('pdf'); break;
      case 'print': await runExport('print'); break;
      case 'mode': setMode(arg); break;
      case 'toggle-toolbar': toggleToolbar(); break;
      case 'toggle-scroll-sync': setScrollSync(!state.scrollSync); break;
      case 'settings': window.markdownerSettings.open(); break;
      default: emit('command', cmd, arg); break;
    }
  });

  document.querySelectorAll('.mode-switch button').forEach((b) => {
    b.addEventListener('click', () => setMode(b.dataset.mode));
  });
  $('btn-open').addEventListener('click', () => api.openDialog());
  $('btn-save').addEventListener('click', () => save());

  // Drag & drop of Markdown files (images dropped into the editor are left to Toast UI).
  const overlay = $('drop-overlay');
  let dragDepth = 0;
  function hasMarkdownFile(e) {
    const items = e.dataTransfer && e.dataTransfer.items;
    if (!items) return false;
    return [...items].some((i) => i.kind === 'file' && (!i.type || i.type.startsWith('text/')));
  }
  window.addEventListener('dragenter', (e) => {
    if (!hasMarkdownFile(e)) return;
    dragDepth++;
    overlay.hidden = false;
  }, true);
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) overlay.hidden = true;
  }, true);
  window.addEventListener('dragover', (e) => {
    if (hasMarkdownFile(e)) e.preventDefault();
  }, true);
  window.addEventListener('drop', (e) => {
    dragDepth = 0;
    overlay.hidden = true;
    const files = [...(e.dataTransfer?.files || [])].filter((f) => MD_EXT.test(f.name));
    if (!files.length) return;
    e.preventDefault();
    e.stopPropagation();
    files.forEach((f) => api.openPath(api.pathForFile(f)));
  }, true);

  // Follow the system light/dark setting.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const md = getMarkdown();
    const keepWysiwyg = { src: state.wysiwygSource, edited: state.wysiwygEdited };
    destroyRich();
    createEditor(md);
    Object.assign(state, { wysiwygSource: keepWysiwyg.src, wysiwygEdited: keepWysiwyg.edited });
    document.body.classList.toggle('theme-dark', isDark());
    setMode(state.mode);
  });

  // ---------- API for search.js / sidebar.js ----------
  window.app = {
    on,
    getMarkdown,
    getMode: () => state.mode,
    getPath: () => state.path,
    isDirty: () => state.dirty,
    getViewerRoot: () => viewerEl.querySelector('.toastui-editor-contents'),
    /** ProseMirror view of the editor the user last worked in (null in Lesen mode). */
    getActiveView: () => {
      if (state.mode === 'view') return null;
      return pmView(state.lastFocused === 'rich' && rich ? rich : editor);
    },
    focusActive: () => (state.lastFocused === 'rich' && rich ? rich : editor).focus(),
    /** { ed, view, rich } for the editor that contains `el`, or null. */
    editorForElement: (el) => {
      if (!el || state.mode === 'view') return null;
      const ed = rich && richEl.contains(el) ? rich : editorEl.contains(el) ? editor : null;
      return ed ? { ed, view: pmView(ed), rich: ed === rich } : null;
    },
    getBaseDir: () => (state.path ? dirname(state.path) : state.baseDir),
    previewTableWidths,
    setTableWidths,
    revealHeading,
    currentHeadingIndex,
    openPath: (p, opts) => api.openPath(p, opts),
    showBanner,
    listDocs: () => docs.map(docInfo),
    activateDoc: activate,
    closeDoc,
    newDoc: () => api.newDoc(),
  };

  // The extended edition may add a renderer script (src/pro/renderer.js); it is missing in
  // the Community Edition.
  api.getEdition().then((ed) => {
    if (!ed.hasProRenderer) return;
    const s = document.createElement('script');
    s.src = new URL('../pro/renderer.js', document.querySelector('script[src="renderer.js"]').src).href;
    document.body.append(s);
  });

  // ---------- boot ----------
  document.body.classList.add(`platform-${api.platform}`);
  document.body.classList.toggle('theme-dark', isDark());
  document.body.classList.toggle('no-toolbar', !state.toolbar);
  createEditor('');
  setMode(state.mode);
  reportState();
  updateCount();
})();
