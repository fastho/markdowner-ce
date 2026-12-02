/* global toastui */
/*
 * Find & replace. Searches the ProseMirror document of the editor last worked in
 * (Raw, Gerendert, either half of Split), or the rendered text in Lesen mode (find only).
 * Matches are highlighted with the CSS Custom Highlight API, so the editor DOM is untouched.
 */
(() => {
  const { TextSelection } = toastui;
  const app = window.app;
  const $ = (id) => document.getElementById(id);

  const bar = $('searchbar');
  const findInput = $('find-input');
  const replaceInput = $('replace-input');
  const counter = $('find-count');
  const caseBtn = $('find-case');
  const wordBtn = $('find-word');
  const regexBtn = $('find-regex');
  const toggleReplaceBtn = $('find-toggle-replace');

  const opts = { caseSensitive: false, wholeWord: false, regex: false };
  let matches = []; // { from, to } for ProseMirror, { range } for DOM
  let current = -1;
  let target = null; // { kind: 'pm', view } | { kind: 'dom', root }
  const highlightsSupported = typeof Highlight !== 'undefined' && CSS.highlights;

  // ---------- matching ----------
  function buildRegex() {
    const q = findInput.value;
    if (!q) return null;
    let source = opts.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (opts.wholeWord) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
    try {
      bar.classList.remove('invalid');
      return new RegExp(source, `gu${opts.caseSensitive ? '' : 'i'}`);
    } catch {
      bar.classList.add('invalid');
      return null;
    }
  }

  function findInProseMirror(view, re) {
    const found = [];
    view.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true;
      // Flatten the block to a string, remembering where each piece lives in the document.
      let text = '';
      const segments = [];
      node.forEach((child, offset) => {
        const start = pos + 1 + offset;
        if (child.isText) {
          segments.push([text.length, start]);
          text += child.text;
        } else {
          segments.push([text.length, start]);
          text += '￼';
        }
      });
      const toPos = (idx) => {
        let seg = segments[0];
        for (const s of segments) { if (s[0] <= idx) seg = s; else break; }
        return seg[1] + (idx - seg[0]);
      };
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        if (!m[0].length) { re.lastIndex++; continue; }
        found.push({ from: toPos(m.index), to: toPos(m.index + m[0].length) });
      }
      return false;
    });
    return found;
  }

  function findInDom(root, re) {
    const found = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.parentElement.closest('.katex-mathml, svg')) continue;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(node.nodeValue))) {
        if (!m[0].length) { re.lastIndex++; continue; }
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        found.push({ range });
      }
    }
    return found;
  }

  function domRange(match) {
    if (match.range) return match.range;
    const { view } = target;
    try {
      const a = view.domAtPos(match.from);
      const b = view.domAtPos(match.to);
      const range = document.createRange();
      range.setStart(a.node, a.offset);
      range.setEnd(b.node, b.offset);
      return range;
    } catch {
      return null;
    }
  }

  // ---------- highlighting & navigation ----------
  function paint() {
    if (!highlightsSupported) return;
    const all = matches.map(domRange).filter(Boolean);
    CSS.highlights.set('md-search', new Highlight(...all));
    const cur = current >= 0 && matches[current] ? domRange(matches[current]) : null;
    if (cur) CSS.highlights.set('md-search-current', new Highlight(cur));
    else CSS.highlights.delete('md-search-current');
  }

  function clearPaint() {
    if (!highlightsSupported) return;
    CSS.highlights.delete('md-search');
    CSS.highlights.delete('md-search-current');
  }

  function updateCounter() {
    if (!findInput.value) counter.textContent = '';
    else if (!matches.length) counter.textContent = 'Keine Treffer';
    else counter.textContent = `${current + 1} von ${matches.length}`;
    bar.classList.toggle('no-results', !!findInput.value && !matches.length);
    const canReplace = target && target.kind === 'pm' && matches.length > 0;
    $('replace-one').disabled = !canReplace;
    $('replace-all').disabled = !canReplace;
  }

  function resolveTarget() {
    const view = app.getActiveView();
    if (view) return { kind: 'pm', view };
    const root = app.getViewerRoot();
    return root ? { kind: 'dom', root } : null;
  }

  /** Recompute matches; keep the current match near `anchor` (a document position). */
  function refresh({ anchor = null } = {}) {
    target = resolveTarget();
    const re = buildRegex();
    matches = target && re
      ? (target.kind === 'pm' ? findInProseMirror(target.view, re) : findInDom(target.root, re))
      : [];
    if (!matches.length) current = -1;
    else if (anchor != null && target.kind === 'pm') {
      current = matches.findIndex((m) => m.from >= anchor);
      if (current < 0) current = 0;
    } else {
      current = Math.min(Math.max(current, 0), matches.length - 1);
    }
    bar.classList.toggle('read-only', !!target && target.kind === 'dom');
    paint();
    updateCounter();
  }

  function reveal() {
    const match = matches[current];
    if (!match) return;
    if (target.kind === 'pm') {
      const { view } = target;
      try {
        const sel = TextSelection.create(view.state.doc, match.from, match.to);
        view.dispatch(view.state.tr.setSelection(sel));
      } catch { /* document changed underneath us */ }
    }
    const range = domRange(match);
    const el = range && (range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement);
    if (el) el.scrollIntoView({ block: 'center' });
    paint();
    updateCounter();
  }

  function step(dir) {
    if (!bar.hidden) refresh();
    if (!matches.length) return;
    current = (current + dir + matches.length) % matches.length;
    reveal();
  }

  // ---------- replace ----------
  function replacementFor(match) {
    if (!opts.regex) return replaceInput.value;
    // Support $1 … in regex mode.
    const re = buildRegex();
    const text = target.view.state.doc.textBetween(match.from, match.to, '\n', '￼');
    re.lastIndex = 0;
    return text.replace(new RegExp(re.source, re.flags.replace('g', '')), replaceInput.value);
  }

  function replaceOne() {
    if (!target || target.kind !== 'pm' || current < 0) return;
    const match = matches[current];
    const { view } = target;
    const replacement = replacementFor(match);
    view.dispatch(view.state.tr.insertText(replacement, match.from, match.to));
    refresh({ anchor: match.from + replacement.length });
    if (matches.length) reveal();
  }

  function replaceAll() {
    if (!target || target.kind !== 'pm' || !matches.length) return;
    const { view } = target;
    const tr = view.state.tr;
    // Back to front, so earlier positions stay valid.
    [...matches].reverse().forEach((m) => tr.insertText(replacementFor(m), m.from, m.to));
    const count = matches.length;
    view.dispatch(tr);
    refresh();
    app.showBanner(`${count} Treffer ersetzt.`, [], { timeout: 2500 });
  }

  // ---------- open / close ----------
  function open({ withReplace = false } = {}) {
    const selected = window.getSelection().toString();
    if (selected && !selected.includes('\n') && selected.length < 200) findInput.value = selected;
    bar.hidden = false;
    bar.classList.toggle('with-replace', withReplace || bar.classList.contains('with-replace'));
    toggleReplaceBtn.setAttribute('aria-expanded', String(bar.classList.contains('with-replace')));
    findInput.focus();
    findInput.select();
    refresh();
    if (matches.length && current < 0) current = 0;
    if (matches.length) reveal();
  }

  function close() {
    bar.hidden = true;
    clearPaint();
    matches = [];
    current = -1;
    if (target && target.kind === 'pm') app.focusActive();
  }

  // ---------- wiring ----------
  let inputTimer = null;
  findInput.addEventListener('input', () => {
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => {
      current = 0;
      refresh();
      if (matches.length) reveal();
    }, 80);
  });
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
  });
  replaceInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); if (e.metaKey || e.ctrlKey) replaceAll(); else replaceOne(); }
  });
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  });

  const toggle = (btn, key) => btn.addEventListener('click', () => {
    opts[key] = !opts[key];
    btn.setAttribute('aria-pressed', String(opts[key]));
    refresh();
    findInput.focus();
  });
  toggle(caseBtn, 'caseSensitive');
  toggle(wordBtn, 'wholeWord');
  toggle(regexBtn, 'regex');

  toggleReplaceBtn.addEventListener('click', () => {
    bar.classList.toggle('with-replace');
    toggleReplaceBtn.setAttribute('aria-expanded', String(bar.classList.contains('with-replace')));
    (bar.classList.contains('with-replace') ? replaceInput : findInput).focus();
  });
  $('find-prev').addEventListener('click', () => step(-1));
  $('find-next').addEventListener('click', () => step(1));
  $('find-close').addEventListener('click', close);
  $('replace-one').addEventListener('click', replaceOne);
  $('replace-all').addEventListener('click', replaceAll);

  app.on('command', (cmd) => {
    if (cmd === 'find') open();
    else if (cmd === 'replace') open({ withReplace: true });
    else if (cmd === 'find-next') { if (bar.hidden) open(); else step(1); }
    else if (cmd === 'find-prev') { if (bar.hidden) open(); else step(-1); }
  });

  // Keep highlights in sync with edits, mode switches and re-rendered views.
  const refreshIfOpen = () => { if (!bar.hidden) refresh(); };
  app.on('change', refreshIfOpen);
  app.on('mode', () => setTimeout(refreshIfOpen, 50));
  app.on('viewer-rendered', refreshIfOpen);
  app.on('load', refreshIfOpen);
})();
