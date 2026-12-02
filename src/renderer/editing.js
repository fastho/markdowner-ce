/* global toastui */
/*
 * Editing helpers on top of Toast UI:
 *  - App shortcuts (⌘S, ⌘O, …) always reach the menu, even while the editor has focus.
 *  - German toolbar with shortcuts in the tooltips; remapped strike/ordered list.
 *  - Internal links: toolbar popup with the document's headings, following links.
 *  - Tab in tables: next cell; in the last cell of the last row a new row.
 * Loaded before renderer.js (which builds the toolbars), uses window.app lazily.
 */
(() => {
  const { Editor, TextSelection } = toastui;
  const api = window.api;
  const isMac = api.platform === 'darwin';
  const MD_EXT = /\.(md|markdown|mdown|mkd|txt)$/i;
  const app = () => window.app;

  // ---------- German labels, with shortcuts where Toast UI has them in both modes ----------
  Editor.setLanguage(['de', 'de-DE'], {
    Markdown: 'Markdown',
    WYSIWYG: 'WYSIWYG',
    Write: 'Verfassen',
    Preview: 'Vorschau',
    Headings: 'Überschriften',
    Paragraph: 'Text',
    Bold: 'Fett (⌘B)',
    Italic: 'Kursiv (⌘I)',
    Strike: 'Durchgestrichen (⇧⌘X)',
    Code: 'Code im Text (⇧⌘C)',
    Line: 'Trennlinie (⌘L)',
    Blockquote: 'Zitat',
    'Unordered list': 'Aufzählung (⇧⌘8)',
    'Ordered list': 'Nummerierte Liste (⇧⌘7)',
    Task: 'Aufgabe',
    Indent: 'Listenpunkt einrücken (Tab) – nur in Listen',
    Outdent: 'Listenpunkt ausrücken (⇧Tab) – nur in Listen',
    'Insert link': 'Link einfügen',
    'Insert CodeBlock': 'Codeblock einfügen',
    'Insert table': 'Tabelle einfügen',
    'Insert image': 'Bild einfügen',
    Heading: 'Überschrift',
    'Image URL': 'Bild-URL',
    'Select image file': 'Bilddatei wählen',
    'Choose a file': 'Datei wählen',
    'No file': 'Keine Datei',
    Description: 'Beschreibung',
    OK: 'OK',
    More: 'Mehr',
    Cancel: 'Abbrechen',
    File: 'Datei',
    URL: 'URL',
    'Link text': 'Linktext',
    'Add row to up': 'Zeile darüber einfügen',
    'Add row to down': 'Zeile darunter einfügen',
    'Add column to left': 'Spalte links einfügen',
    'Add column to right': 'Spalte rechts einfügen',
    'Remove row': 'Zeile löschen',
    'Remove column': 'Spalte löschen',
    'Align column to left': 'Links ausrichten',
    'Align column to center': 'Zentrieren',
    'Align column to right': 'Rechts ausrichten',
    'Remove table': 'Tabelle löschen',
    'Would you like to paste as table?': 'Als Tabelle einfügen?',
    'Text color': 'Textfarbe',
    'Auto scroll enabled': 'Mitscrollen an',
    'Auto scroll disabled': 'Mitscrollen aus',
    'Choose language': 'Sprache wählen',
  });

  // ---------- paths ----------
  function joinPath(base, rel) {
    const parts = `${base}/${rel}`.split('/');
    const out = [];
    for (const part of parts) {
      if (part === '..') out.pop();
      else if (part !== '.' && part !== '') out.push(part);
    }
    return `/${out.join('/')}`;
  }

  function relativePath(fromDir, toFile) {
    const a = fromDir.split('/').filter(Boolean);
    const b = toFile.split('/').filter(Boolean);
    let i = 0;
    while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
    return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
  }

  // Spaces and parentheses would end a Markdown link target.
  const encodeTarget = (p) => p.replace(/%/g, '%25').replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

  // ---------- following links ----------
  function jumpToAnchor(anchor) {
    const headings = window.mdUtil.parseHeadings(app().getMarkdown());
    let i = headings.findIndex((h) => h.slug === anchor);
    if (i < 0) i = headings.findIndex((h) => window.mdUtil.slug(h.text) === window.mdUtil.slug(anchor));
    if (i < 0) {
      app().showBanner(`Abschnitt „#${anchor}“ gibt es in diesem Dokument nicht.`, [], { timeout: 4000, tone: 'warn' });
      return;
    }
    app().revealHeading(i, headings[i].line);
  }

  async function followLink(href) {
    const target = href.trim();
    if (!target) return;
    if (target.startsWith('#')) {
      jumpToAnchor(decode(target.slice(1)));
      return;
    }
    if (/^(https?:|mailto:)/i.test(target)) {
      api.openExternal(target);
      return;
    }
    let pathPart = target;
    if (/^file:\/\//i.test(target)) pathPart = target.replace(/^file:\/\//i, '');
    else if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      app().showBanner(`Diese Art von Link kann Markdowner nicht öffnen: ${target}`, [], { timeout: 5000, tone: 'warn' });
      return;
    }
    const hash = pathPart.indexOf('#');
    const anchor = hash >= 0 ? decode(pathPart.slice(hash + 1)) : null;
    const filePart = decode(hash >= 0 ? pathPart.slice(0, hash) : pathPart);
    const base = app().getBaseDir();
    if (!filePart.startsWith('/') && !base) {
      app().showBanner('Speichere das Dokument zuerst – erst dann lassen sich relative Links auflösen.', [], { timeout: 5000, tone: 'warn' });
      return;
    }
    const abs = filePart.startsWith('/') ? joinPath('', filePart) : joinPath(base, filePart);
    if (abs === app().getPath()) {
      if (anchor) jumpToAnchor(anchor);
      return;
    }
    if (MD_EXT.test(abs)) {
      api.openPath(abs, { replace: true, anchor });
      return;
    }
    const shown = await api.revealFile(abs);
    if (!shown) app().showBanner(`Datei nicht gefunden: ${abs}`, [], { timeout: 5000, tone: 'warn' });
  }

  /** In Raw mode a link is text: find the [text](target) around the cursor. */
  function linkAtCursor(ed) {
    const [[line, ch]] = ed.getSelection();
    const text = ed.getMarkdown().split('\n')[line - 1] || '';
    const pos = ch - 1;
    const re = /!?\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)|<((?:https?:|mailto:)[^>]+)>/g;
    let m;
    while ((m = re.exec(text))) {
      if (pos >= m.index && pos <= m.index + m[0].length) return m[2] || m[3];
    }
    return null;
  }

  const modDown = (e) => (isMac ? e.metaKey : e.ctrlKey);

  document.addEventListener('click', (e) => {
    const viewer = document.getElementById('viewer');
    const anchorEl = e.target.closest && e.target.closest('a[href]');
    // Lesen mode: plain click follows every link.
    if (anchorEl && viewer.contains(anchorEl)) {
      e.preventDefault();
      e.stopPropagation();
      followLink(anchorEl.getAttribute('href'));
      return;
    }
    if (!modDown(e)) return;
    // Editors: ⌘-click follows, a plain click keeps editing.
    const target = app().editorForElement(e.target);
    if (!target) return;
    let href = null;
    if (anchorEl && target.ed.isWysiwygMode()) href = anchorEl.getAttribute('href');
    else if (target.ed.isMarkdownMode()) href = linkAtCursor(target.ed);
    if (!href) return;
    e.preventDefault();
    e.stopPropagation();
    followLink(href);
  }, true);

  // Show a hand over links while ⌘ is held, as a hint that they can be followed.
  const setModClass = (e) => document.body.classList.toggle('mod-down', modDown(e));
  window.addEventListener('keydown', setModClass, true);
  window.addEventListener('keyup', setModClass, true);
  window.addEventListener('blur', () => document.body.classList.remove('mod-down'));

  // ---------- internal link popup ----------
  const popup = document.createElement('div');
  popup.className = 'link-popup';
  popup.hidden = true;
  popup.innerHTML = `
    <div class="link-popup-head">Interner Link</div>
    <input type="text" class="link-popup-search" placeholder="Überschrift suchen" spellcheck="false" aria-label="Überschrift suchen">
    <div class="link-popup-list" role="listbox"></div>
    <button type="button" class="link-popup-file">Andere Markdown-Datei verlinken …</button>`;
  document.body.append(popup);
  const search = popup.querySelector('.link-popup-search');
  const list = popup.querySelector('.link-popup-list');
  let popupEditor = null;
  let popupSelection = '';

  function insertLink(url, text) {
    const ed = popupEditor;
    closePopup();
    if (!ed) return;
    ed.exec('addLink', { linkUrl: url, linkText: popupSelection || text });
    ed.focus();
  }

  function renderList() {
    const q = search.value.trim().toLowerCase();
    const headings = window.mdUtil.parseHeadings(app().getMarkdown())
      .filter((h) => !q || h.text.toLowerCase().includes(q));
    list.innerHTML = '';
    if (!headings.length) {
      list.innerHTML = `<p class="link-popup-empty">${q ? 'Keine passende Überschrift.' : 'Das Dokument hat noch keine Überschriften.'}</p>`;
      return;
    }
    const min = Math.min(...headings.map((h) => h.level));
    headings.forEach((h) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'link-popup-item';
      b.style.setProperty('--depth', h.level - min);
      b.innerHTML = '<span class="t"></span><span class="s"></span>';
      b.querySelector('.t').textContent = h.text;
      b.querySelector('.s').textContent = `#${h.slug}`;
      b.addEventListener('click', () => insertLink(`#${h.slug}`, h.text));
      list.append(b);
    });
  }

  function openPopup(button, ed) {
    popupEditor = ed;
    popupSelection = ed.getSelectedText ? ed.getSelectedText().trim() : '';
    search.value = '';
    renderList();
    popup.hidden = false;
    const r = button.getBoundingClientRect();
    const left = Math.min(r.left, window.innerWidth - popup.offsetWidth - 12);
    popup.style.left = `${Math.max(12, left)}px`;
    popup.style.top = `${r.bottom + 6}px`;
    search.focus();
  }

  function closePopup() {
    popup.hidden = true;
  }

  search.addEventListener('input', renderList);
  popup.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closePopup(); popupEditor && popupEditor.focus(); }
    if (e.key === 'Enter' && e.target === search) {
      e.preventDefault();
      const first = list.querySelector('.link-popup-item');
      if (first) first.click();
    }
  });
  document.addEventListener('mousedown', (e) => {
    if (!popup.hidden && !popup.contains(e.target) && !e.target.closest('.md-internal-link')) closePopup();
  }, true);

  popup.querySelector('.link-popup-file').addEventListener('click', async () => {
    const ed = popupEditor;
    const base = app().getPath() ? app().getBaseDir() : null;
    if (!base) {
      closePopup();
      app().showBanner('Speichere das Dokument zuerst – Links auf andere Dateien werden relativ zum Dokument gesetzt.', [], { timeout: 6000, tone: 'warn' });
      return;
    }
    closePopup();
    const file = await api.chooseMarkdownFile(base);
    if (!file) { ed.focus(); return; }
    popupEditor = ed;
    const name = file.split('/').pop().replace(MD_EXT, '');
    insertLink(encodeTarget(relativePath(base, file)), name);
  });

  /** Toolbar item for an editor; `getEditor` returns the editor the toolbar belongs to. */
  function internalLinkItem(getEditor) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'toastui-editor-toolbar-icons md-internal-link';
    button.setAttribute('aria-label', 'Interner Link');
    button.addEventListener('mousedown', (e) => e.preventDefault()); // keep the editor selection
    button.addEventListener('click', () => {
      if (!popup.hidden && popupEditor === getEditor()) closePopup();
      else openPopup(button, getEditor());
    });
    return { name: 'internalLink', tooltip: 'Interner Link: Überschrift oder andere Datei', el: button };
  }

  // ---------- Tab in tables ----------
  function cellBounds(text) {
    const pipes = [];
    let inCode = false;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\\') { i++; continue; }
      if (text[i] === '`') inCode = !inCode;
      if (text[i] === '|' && !inCode) pipes.push(i);
    }
    return pipes;
  }

  const isTableLine = (text) => text !== undefined && text.includes('|') && text.trim() !== '';
  const isSeparator = (text) => /^[\s>]*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/.test(text);

  /** Raw mode: Tab/⇧Tab move between cells; Tab in the very last cell adds a row. */
  function mdTableTab(ed, back) {
    const [[line, ch]] = ed.getSelection();
    const lines = ed.getMarkdown().split('\n');
    const text = lines[line - 1];
    if (!isTableLine(text)) return false;
    // Must be part of a table: a separator row somewhere in this block of table lines.
    let top = line - 1;
    while (top > 0 && isTableLine(lines[top - 1])) top--;
    let bottom = line - 1;
    while (bottom < lines.length - 1 && isTableLine(lines[bottom + 1])) bottom++;
    if (!lines.slice(top, bottom + 1).some(isSeparator)) return false;

    const caret = ch - 1;
    const pipes = cellBounds(text);
    const cellStart = (pipe, lineText) => (lineText[pipe + 1] === ' ' ? pipe + 2 : pipe + 1);
    const place = (l, idx) => ed.setSelection([l, idx + 1], [l, idx + 1]);
    const isRow = (l) => l - 1 >= top && l - 1 <= bottom && !isSeparator(lines[l - 1]);

    if (back) {
      const before = pipes.filter((p) => p < caret);
      if (before.length >= 2) { place(line, cellStart(before[before.length - 2], text)); return true; }
      let l = line - 1;
      while (l >= 1 && !isRow(l) && l - 1 >= top) l--;
      if (l >= 1 && isRow(l)) {
        const pp = cellBounds(lines[l - 1]);
        if (pp.length >= 2) place(l, cellStart(pp[pp.length - 2], lines[l - 1]));
      }
      return true;
    }

    const next = pipes.find((p) => p >= caret);
    const hasNextCell = next !== undefined && pipes.some((p) => p > next) && text.slice(next + 1).trim() !== '';
    if (hasNextCell) { place(line, cellStart(next, text)); return true; }

    // Last cell: next row, or a new one after the last row.
    let l = line + 1;
    while (l - 1 <= bottom && !isRow(l)) l++;
    if (l - 1 <= bottom) {
      const pp = cellBounds(lines[l - 1]);
      place(l, pp.length ? cellStart(pp[0], lines[l - 1]) : 0);
      return true;
    }
    const header = lines.slice(top, bottom + 1).find((t) => !isSeparator(t));
    const cols = window.mdUtil.splitRow(header || text).length;
    const prefix = text.match(/^[\s>]*/)[0];
    const row = `${prefix}|${'  |'.repeat(cols)}`;
    ed.replaceSelection(`\n${row}`, [line, text.length + 1], [line, text.length + 1]);
    place(line + 1, prefix.length + 2);
    return true;
  }

  /** Gerendert: Tab in the last cell of the last row adds a row; else move between cells. */
  function wwTableTab(ed, view, back) {
    const { $from } = view.state.selection;
    let d = $from.depth;
    while (d > 0 && !/Cell$/.test($from.node(d).type.name)) d--;
    if (d < 3) return false;
    const row = $from.node(d - 1);
    const section = $from.node(d - 2);
    const table = $from.node(d - 3);
    const lastCell = $from.index(d - 1) === row.childCount - 1;
    const lastSection = $from.index(d - 3) === table.childCount - 1;
    const lastRow = lastSection && $from.index(d - 2) === section.childCount - 1;

    if (!back && lastCell && lastRow) {
      const rowEnd = $from.after(d - 1);
      ed.exec('addRowToDown');
      const state = view.state;
      const sel = TextSelection.near(state.doc.resolve(Math.min(rowEnd + 3, state.doc.content.size)), 1);
      view.dispatch(state.tr.setSelection(sel).scrollIntoView());
      return true;
    }
    const doc = view.state.doc;
    const from = back ? doc.resolve($from.before(d)) : doc.resolve($from.after(d));
    const sel = TextSelection.findFrom(from, back ? -1 : 1, true);
    // Stay inside the table.
    const tableStart = $from.before(d - 3);
    const tableEnd = $from.after(d - 3);
    if (!sel || sel.from < tableStart || sel.from > tableEnd) return true;
    view.dispatch(view.state.tr.setSelection(sel).scrollIntoView());
    return true;
  }

  // ---------- keyboard ----------
  function parseAccelerator(acc) {
    const parts = acc.split('+');
    const key = parts.pop();
    const has = (...names) => parts.some((p) => names.includes(p));
    const cmdOrCtrl = has('CmdOrCtrl', 'CommandOrControl');
    const need = {
      meta: has('Cmd', 'Command') || (cmdOrCtrl && isMac),
      ctrl: has('Ctrl', 'Control') || (cmdOrCtrl && !isMac),
      alt: has('Alt', 'Option'),
      shift: has('Shift'),
    };
    const lower = key.toLowerCase();
    return (e) => {
      if (e.metaKey !== need.meta || e.ctrlKey !== need.ctrl || e.altKey !== need.alt) return false;
      if (/^[a-z]$/.test(lower)) {
        return e.shiftKey === need.shift && (e.key.toLowerCase() === lower || e.code === `Key${key.toUpperCase()}`);
      }
      if (/^[0-9]$/.test(lower)) return e.shiftKey === need.shift && (e.key === key || e.code === `Digit${key}`);
      if (key === ',') return e.key === ',' || e.code === 'Comma';
      if (key === '?') return e.key === '?' || (e.shiftKey && (e.code === 'Slash' || e.code === 'Minus'));
      return e.key === key;
    };
  }

  let appShortcuts = [];
  api.getAppShortcuts().then((list) => {
    appShortcuts = list.map((accelerator) => ({ accelerator, matches: parseAccelerator(accelerator) }));
  });

  window.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const target = app() && app().editorForElement(document.activeElement);

    if (target && modDown(e) && e.shiftKey && !e.altKey) {
      // Replacements for Toast UI shortcuts that collide with the menu (⌘S, ⌘O).
      const command = e.code === 'KeyX' || e.key.toLowerCase() === 'x' ? 'strike'
        : e.code === 'Digit7' ? 'orderedList'
          : e.code === 'Digit8' ? 'bulletList' : null;
      if (command) {
        e.preventDefault();
        e.stopPropagation();
        target.ed.exec(command);
        return;
      }
    }

    if (target && e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const handled = target.ed.isWysiwygMode()
        ? wwTableTab(target.ed, target.view, e.shiftKey)
        : mdTableTab(target.ed, e.shiftKey);
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
    }

    // Menu shortcuts win everywhere: the editor would otherwise swallow some of them
    // (⌘S = strikethrough, ⌘O = numbered list in Toast UI). The window hands them
    // to the menu item itself, so they behave the same inside and outside the editor.
    const shortcut = appShortcuts.find((s) => s.matches(e));
    if (shortcut) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) api.runMenuShortcut(shortcut.accelerator);
    }
  }, true);

  window.editing = { internalLinkItem, followLink, jumpToAnchor };
})();
