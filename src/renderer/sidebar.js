/*
 * Sidebar: the window's open documents on top, below two panels – outline (headings of the
 * document) and files (Markdown files in the document's folder or a chosen folder).
 */
(() => {
  const app = window.app;
  const api = window.api;
  const $ = (id) => document.getElementById(id);

  const sidebar = $('sidebar');
  const outlineList = $('outline-list');
  const filesTree = $('files-tree');
  const filesRootName = $('files-root-name');

  const store = {
    get(key, fallback) { try { return localStorage.getItem(`markdowner.${key}`) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(`markdowner.${key}`, value); } catch { /* ignore */ } },
  };

  let visible = store.get('sidebar', 'off') === 'on';
  let panel = store.get('sidebarPanel', 'outline');
  let chosenRoot = null; // folder picked by the user; otherwise follow the document
  const expanded = new Set();

  const dirname = (p) => p.slice(0, Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')));
  const basename = (p) => p.split(/[\\/]/).pop();

  // ---------- visibility & panels ----------
  function applyVisibility() {
    document.body.classList.toggle('sidebar-open', visible);
    sidebar.hidden = !visible;
    $('btn-sidebar').setAttribute('aria-pressed', String(visible));
  }

  function showPanel(name) {
    panel = name;
    store.set('sidebarPanel', name);
    sidebar.querySelectorAll('.sidebar-tabs button').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.panel === name));
    });
    $('panel-outline').hidden = name !== 'outline';
    $('panel-files').hidden = name !== 'files';
    if (name === 'outline') renderOutline();
    else renderFiles();
  }

  function setVisible(v) {
    visible = v;
    store.set('sidebar', v ? 'on' : 'off');
    applyVisibility();
    if (v) showPanel(panel);
  }

  // ---------- outline ----------
  function renderOutline() {
    if (!visible || panel !== 'outline') return;
    const headings = window.mdUtil.parseHeadings(app.getMarkdown());
    outlineList.innerHTML = '';
    if (!headings.length) {
      outlineList.innerHTML = '<p class="sidebar-empty">Keine Überschriften im Dokument.</p>';
      return;
    }
    const minLevel = Math.min(...headings.map((h) => h.level));
    headings.forEach((h, index) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'outline-item';
      b.style.setProperty('--depth', h.level - minLevel);
      b.dataset.level = h.level;
      b.textContent = h.text;
      b.title = b.textContent;
      b.addEventListener('click', () => {
        pin(index);
        app.revealHeading(index, h.line);
      });
      outlineList.append(b);
    });
    markCurrent();
  }

  // The heading whose section holds the cursor (Lesen: the section at the top) is marked.
  let currentIndex = -1;
  function markCurrent() {
    if (!visible || panel !== 'outline') return;
    const index = pinned ? pinned.index : app.currentHeadingIndex();
    const items = outlineList.querySelectorAll('.outline-item');
    items.forEach((b, i) => {
      b.classList.toggle('current', i === index);
      if (i === index) b.setAttribute('aria-current', 'location'); else b.removeAttribute('aria-current');
    });
    if (index !== currentIndex && items[index]) items[index].scrollIntoView({ block: 'nearest' });
    currentIndex = index;
  }
  // A click in the outline marks the clicked heading at once and keeps it marked – while the
  // document scrolls there (no flicker through the headings in between) and afterwards,
  // until the user scrolls or moves the cursor.
  let pinned = null; // { index, settling }
  let settleTimer = null;
  function settle() {
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (pinned) pinned.settling = false; }, 250);
  }
  function pin(index) {
    pinned = { index, settling: true };
    settle();
    markCurrent();
  }
  function unpin() { pinned = null; clearTimeout(settleTimer); }
  function onUserActivity() {
    if (pinned) {
      if (pinned.settling) { settle(); return; } // still the scroll/cursor move from the click
      unpin();
    }
    scheduleMark();
  }
  let markPending = false;
  function scheduleMark() {
    if (markPending) return;
    markPending = true;
    requestAnimationFrame(() => { markPending = false; markCurrent(); });
  }

  // ---------- files ----------
  function currentRoot() {
    if (chosenRoot) return chosenRoot;
    const p = app.getPath();
    return p ? dirname(p) : null;
  }

  async function renderDir(dir, container, depth) {
    let entries;
    try {
      entries = await api.listDir(dir);
    } catch (err) {
      container.innerHTML = `<p class="sidebar-empty">Ordner nicht lesbar.</p>`;
      return;
    }
    container.innerHTML = '';
    if (!entries.length && depth === 0) {
      container.innerHTML = '<p class="sidebar-empty">Keine Markdown-Dateien in diesem Ordner.</p>';
      return;
    }
    const currentPath = app.getPath();
    for (const entry of entries) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `file-item ${entry.isDir ? 'is-dir' : 'is-file'}`;
      row.style.setProperty('--depth', depth);
      row.title = entry.path;
      const icon = document.createElement('span');
      icon.className = 'file-icon';
      icon.setAttribute('aria-hidden', 'true');
      const label = document.createElement('span');
      label.className = 'file-label';
      label.textContent = entry.name;
      row.append(icon, label);
      container.append(row);

      if (entry.isDir) {
        const children = document.createElement('div');
        children.className = 'file-children';
        container.append(children);
        const isOpen = expanded.has(entry.path);
        row.setAttribute('aria-expanded', String(isOpen));
        if (isOpen) renderDir(entry.path, children, depth + 1);
        else children.hidden = true;
        row.addEventListener('click', () => {
          const open = !expanded.has(entry.path);
          if (open) expanded.add(entry.path); else expanded.delete(entry.path);
          row.setAttribute('aria-expanded', String(open));
          children.hidden = !open;
          if (open) renderDir(entry.path, children, depth + 1);
        });
      } else {
        if (entry.path === currentPath) row.classList.add('active');
        row.addEventListener('click', () => app.openPath(entry.path, { replace: true }));
      }
    }
  }

  function renderFiles() {
    if (!visible || panel !== 'files') return;
    const root = currentRoot();
    filesRootName.textContent = root ? basename(root) || root : 'Kein Ordner';
    filesRootName.title = root || '';
    if (!root) {
      filesTree.innerHTML = '<p class="sidebar-empty">Speichere das Dokument oder wähle einen Ordner, um Dateien zu sehen.</p>';
      return;
    }
    renderDir(root, filesTree, 0);
  }

  // ---------- new file ----------
  // "+" asks for a name in a field above the tree; the file is created in the shown folder
  // (or a subfolder: "notizen/idee") and opened. Without a folder it opens an untitled document.
  let newFileRow = null;
  function closeNewFile() {
    if (newFileRow) newFileRow.remove();
    newFileRow = null;
  }
  async function startNewFile() {
    const root = currentRoot();
    // No folder yet: a new untitled document, which gets its place when it is saved first.
    if (!root) { app.newDoc(); return; }
    if (!visible) { panel = 'files'; setVisible(true); } else if (panel !== 'files') showPanel('files');
    if (newFileRow) { newFileRow.querySelector('input').select(); return; }
    newFileRow = document.createElement('form');
    newFileRow.className = 'file-new';
    newFileRow.innerHTML = '<input type="text" spellcheck="false" aria-label="Name der neuen Datei" placeholder="Name der neuen Datei" /><p class="file-new-error" hidden></p>';
    const input = newFileRow.querySelector('input');
    const error = newFileRow.querySelector('.file-new-error');
    input.value = 'Unbenannt.md';
    filesTree.before(newFileRow);
    input.focus();
    input.setSelectionRange(0, input.value.length - 3);
    let busy = false;
    newFileRow.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy || !input.value.trim()) return;
      busy = true;
      try {
        const file = await api.createFile(root, input.value);
        closeNewFile();
        // Keep showing this folder, even when the new file lies in a subfolder.
        chosenRoot = root;
        // Show the folders on the way to the new file.
        for (let d = dirname(file); d.length > root.length; d = dirname(d)) expanded.add(d);
        renderFiles();
        app.openPath(file, { replace: true });
      } catch (err) {
        error.textContent = String(err.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
        error.hidden = false;
        input.focus();
      } finally {
        busy = false;
      }
    });
    input.addEventListener('input', () => { error.hidden = true; });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeNewFile(); }
    });
    input.addEventListener('blur', () => {
      // Leave the field open while it shows an error; otherwise clicking elsewhere cancels.
      setTimeout(() => { if (newFileRow && !busy && error.hidden && !newFileRow.contains(document.activeElement)) closeNewFile(); }, 150);
    });
  }

  // ---------- open documents ----------
  // The documents of this window, in the order they were opened. A dot marks unsaved
  // changes; × (shown on hover, or instead of the dot) closes, as does a middle click.
  const docList = $('doc-list');
  function renderDocs() {
    docList.innerHTML = '';
    for (const d of app.listDocs()) {
      const row = document.createElement('div');
      row.className = `doc-item${d.active ? ' active' : ''}${d.dirty ? ' dirty' : ''}`;
      row.setAttribute('role', 'listitem');
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'doc-open';
      open.textContent = d.name;
      open.title = d.path || (d.isHelp ? d.name : `${d.name} (nicht gespeichert)`);
      if (d.active) open.setAttribute('aria-current', 'page');
      open.addEventListener('click', () => app.activateDoc(d.id));
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'doc-close';
      close.title = d.dirty ? 'Ungespeichert – schließen' : 'Schließen (⌘W)';
      close.setAttribute('aria-label', `${d.name} schließen`);
      close.addEventListener('click', () => app.closeDoc(d.id));
      row.addEventListener('auxclick', (e) => { if (e.button === 1) app.closeDoc(d.id); });
      row.append(open, close);
      docList.append(row);
      if (d.active) requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest' }));
    }
  }
  let docsPending = false;
  app.on('docs', () => {
    if (docsPending) return;
    docsPending = true;
    requestAnimationFrame(() => { docsPending = false; renderDocs(); });
  });
  // A second document: show the list.
  app.on('doc-added', () => { if (!visible) setVisible(true); });
  $('doc-new').addEventListener('click', () => app.newDoc());

  // ---------- wiring ----------
  sidebar.querySelectorAll('.sidebar-tabs button').forEach((b) => {
    b.addEventListener('click', () => showPanel(b.dataset.panel));
  });
  $('btn-sidebar').addEventListener('click', () => setVisible(!visible));
  $('files-choose').addEventListener('click', async () => {
    const dir = await api.chooseFolder();
    if (!dir) return;
    chosenRoot = dir;
    expanded.clear();
    closeNewFile();
    renderFiles();
  });
  $('files-refresh').addEventListener('click', renderFiles);
  $('files-new').addEventListener('click', startNewFile);

  let outlineTimer = null;
  app.on('change', () => {
    clearTimeout(outlineTimer);
    outlineTimer = setTimeout(renderOutline, 200);
  });
  app.on('load', ({ pathChanged }) => {
    renderOutline();
    if (pathChanged) renderFiles();
  });
  app.on('command', (cmd, arg) => {
    if (cmd === 'toggle-sidebar') setVisible(!visible);
    else if (cmd === 'sidebar') {
      if (visible && panel === arg) setVisible(false);
      else { panel = arg; setVisible(true); }
    } else if (cmd === 'new-file-here') startNewFile();
  });
  document.addEventListener('selectionchange', onUserActivity);
  $('viewer').addEventListener('scroll', onUserActivity, { passive: true });
  // Smooth scrolling in the editors after a click: wait for it to end.
  document.addEventListener('scroll', () => { if (pinned && pinned.settling) settle(); }, { capture: true, passive: true });
  app.on('mode', () => { unpin(); scheduleMark(); });
  app.on('viewer-rendered', scheduleMark);
  window.addEventListener('focus', () => { if (visible && panel === 'files') renderFiles(); });

  applyVisibility();
  if (visible) showPanel(panel);
})();
