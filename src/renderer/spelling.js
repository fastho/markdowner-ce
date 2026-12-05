/* global toastui */
/*
 * Spell checking with the macOS spell checker. Chromium's own marking is switched off in the
 * editors: it underlines only words typed after a document was opened, and it checks words
 * without a following full stop, so abbreviations like "bzw." count as wrong. Instead this
 * asks the system about every word in the visible editors (or the Lesen view) and marks the
 * unknown ones with the CSS Custom Highlight API – the editor DOM stays untouched.
 *
 * - Live (Bearbeiten → Rechtschreibung → Beim Schreiben prüfen): marks follow every edit.
 * - Otherwise ⌘; checks on demand; the marks stay until hidden or another document opens.
 * Each ⌘; selects the next mistake after the cursor.
 */
(() => {
  const { TextSelection } = toastui;
  const app = window.app;
  const api = window.api;
  const $ = (id) => document.getElementById(id);

  const supported = typeof Highlight !== 'undefined' && CSS.highlights;
  // Code, formulas, URLs and Markdown syntax are not prose.
  const SKIP = [
    'code', 'pre', 'kbd', 'samp', 'svg', 'math', '.katex', '.md-mermaid',
    '.toastui-editor-md-code', '.toastui-editor-md-code-block', '.toastui-editor-md-custom-block',
    '.toastui-editor-md-link-url', '.toastui-editor-md-html', '.toastui-editor-md-meta',
    '.toastui-editor-md-delimiter', '.toastui-editor-md-front-matter',
  ].join(', ');
  const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
  const URLISH = /(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)\S+|\S+@\S+\.\S+/giu;

  const statusNext = $('status-spelling-next');
  const statusClose = $('status-spelling-close');

  let live = false; // "Beim Schreiben prüfen"
  let manual = false; // checked with ⌘; while live is off
  let marks = []; // { range, root }, in document order per root
  const known = new Map(); // word (with "." if a full stop follows) → misspelled?
  const ignored = new Set(); // "Ignorieren" in the right-click menu, while the document is open

  const active = () => live || manual;

  function roots() {
    if (app.getMode() === 'view') return [app.getViewerRoot()].filter(Boolean);
    // #editor holds a Markdown and a WYSIWYG ProseMirror; only the visible one counts.
    return [...document.querySelectorAll('#editor .ProseMirror, #editor-rich .ProseMirror')]
      .filter((el) => el.offsetParent !== null);
  }

  /** Chromium's underline would only add a second, incomplete set of marks. */
  function silenceChromium() {
    document.querySelectorAll('#editor [contenteditable], #editor-rich [contenteditable]').forEach((el) => {
      if (el.spellcheck) el.spellcheck = false;
    });
  }

  function wordsIn(root) {
    const found = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.data.replace(URLISH, (m) => ' '.repeat(m.length));
      for (const m of text.matchAll(WORD)) {
        const word = m[0];
        if (word.length < 2) continue;
        const before = text[m.index - 1] || '';
        const after = text[m.index + word.length] || '';
        const afterNext = text[m.index + word.length + 1] || '';
        // Parts of identifiers, numbers or file names (foo_bar, 3D, datei.md) are skipped.
        if (/[\p{N}_]/u.test(before + after) || (after === '.' && /\p{L}/u.test(afterNext))) continue;
        // A following full stop is part of the question: "bzw." is right, "bzw" is not.
        found.push({ node, start: m.index, end: m.index + word.length, key: after === '.' ? `${word}.` : word, word });
      }
    }
    return found;
  }

  // Right after start the system spell checker may not answer yet (it would call every word
  // right, and that would be cached): try again shortly.
  let readyTimer = null;
  function whenReady() {
    if (api.spellReady()) return true;
    clearTimeout(readyTimer);
    readyTimer = setTimeout(() => { if (active()) check(); }, 400);
    return false;
  }

  /**
   * Marks all unknown words in the visible editors. Each lookup asks the browser process
   * (about 2 ms), so new words are looked up in short slices between which the editor stays
   * responsive; the marks grow as the answers come in. Resolves when done (false if a newer
   * check took over).
   */
  let checkRun = 0;
  const SLICE_MS = 20;
  function check() {
    silenceChromium();
    if (!whenReady()) return Promise.resolve(false);
    const run = ++checkRun;
    const found = roots().map((root) => ({ root, words: wordsIn(root) }));
    const unknown = [...new Set(found.flatMap((f) => f.words.map((w) => w.key)))].filter((k) => !known.has(k));
    return new Promise((resolve) => {
      const step = () => {
        if (run !== checkRun) { resolve(false); return; }
        const start = performance.now();
        while (unknown.length && performance.now() - start < SLICE_MS) {
          const batch = unknown.splice(0, 5);
          const bad = new Set(api.misspelledWords(batch));
          batch.forEach((k) => known.set(k, bad.has(k)));
        }
        buildMarks(found);
        if (unknown.length) { setTimeout(step, 0); return; }
        resolve(true);
      };
      step();
    });
  }

  function buildMarks(found) {
    marks = [];
    for (const { root, words } of found) {
      for (const w of words) {
        if (!known.get(w.key) || ignored.has(w.word)) continue;
        const range = new Range();
        range.setStart(w.node, w.start);
        range.setEnd(w.node, w.end);
        marks.push({ range, root });
      }
    }
    paint();
    showStatus();
  }

  /** The word at the cursor is left unmarked – it may still be being typed. */
  function paint() {
    if (!supported) return;
    const sel = window.getSelection();
    const caret = sel.rangeCount && sel.isCollapsed && app.getMode() !== 'view' ? sel.getRangeAt(0) : null;
    const atCaret = (r) => {
      if (!caret) return false;
      try { return r.comparePoint(caret.startContainer, caret.startOffset) === 0; } catch { return false; }
    };
    CSS.highlights.set('md-spelling', new Highlight(...marks.filter((m) => !atCaret(m.range)).map((m) => m.range)));
  }
  let paintPending = false;
  document.addEventListener('selectionchange', () => {
    if (!marks.length || paintPending) return;
    paintPending = true;
    requestAnimationFrame(() => { paintPending = false; paint(); });
  });

  function showStatus() {
    const main = roots()[0];
    const n = marks.filter((m) => m.root === main).length;
    // Live: the counter appears only when there is something to fix.
    document.body.classList.toggle('spelling-active', manual || (live && n > 0));
    document.body.classList.toggle('spelling-live', live);
    statusNext.textContent = n === 0 ? 'Keine Rechtschreibfehler'
      : n === 1 ? '1 Rechtschreibfehler' : `${n} Rechtschreibfehler`;
    statusNext.title = n ? 'Nächsten Fehler auswählen (⌘;)' : '';
  }

  function clearMarks() {
    marks = [];
    if (supported) CSS.highlights.delete('md-spelling');
    showStatus();
  }

  /** Selects the first mistake after the cursor in the editor last worked in (wraps around). */
  function selectNext() {
    const view = app.getActiveView();
    const root = view ? view.dom : roots()[0];
    const mine = marks.filter((m) => m.root === root);
    if (!mine.length) return;
    const sel = window.getSelection();
    let next = mine[0];
    if (sel.rangeCount && root.contains(sel.anchorNode)) {
      const cursor = sel.getRangeAt(0);
      next = mine.find((m) => m.range.compareBoundaryPoints(Range.START_TO_END, cursor) > 0
        && m.range.compareBoundaryPoints(Range.END_TO_END, cursor) > 0) || mine[0];
    }
    if (view) {
      try {
        const from = view.posAtDOM(next.range.startContainer, next.range.startOffset);
        const to = view.posAtDOM(next.range.endContainer, next.range.endOffset);
        view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)).scrollIntoView());
        view.focus();
      } catch { /* the document changed underneath */ }
    } else {
      sel.removeAllRanges();
      sel.addRange(next.range.cloneRange());
    }
    next.range.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
  }

  function setLive(on) {
    live = !!on;
    manual = false;
    if (live) check(); else clearMarks();
  }

  // Keep the marks in step with edits, mode changes and re-rendering.
  let timer = null;
  const recheck = (delay = 300) => {
    silenceChromium();
    if (!active()) return;
    clearTimeout(timer);
    timer = setTimeout(check, delay);
  };
  app.on('change', () => recheck());
  app.on('mode', () => recheck(50));
  app.on('viewer-rendered', () => recheck(0));
  app.on('load', () => {
    ignored.clear();
    manual = false;
    clearMarks();
    recheck(50);
  });
  app.on('command', (cmd, arg) => {
    if (cmd === 'spell-check') {
      if (!live) manual = true;
      check().then((done) => { if (done) selectNext(); });
    } else if (cmd === 'spell-clear') { manual = false; clearMarks(); }
    else if (cmd === 'spell-live') setLive(arg);
    else if (cmd === 'spell-forget') { known.clear(); recheck(0); } // learned: "Wort" and "Wort." alike
    else if (cmd === 'spell-ignore') { ignored.add(arg); if (active()) check(); }
  });
  statusNext.addEventListener('click', selectNext);
  statusClose.addEventListener('click', () => { manual = false; clearMarks(); });

  silenceChromium();
  showStatus();
  api.getSpellLive().then(setLive).catch(() => {});
})();
