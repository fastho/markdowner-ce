/*
 * Column widths by dragging a column border in Gerendert, Split (right side) and Lesen.
 * The result is stored in the table's separator row (see markdown-utils.js);
 * double-clicking a border resets the table to automatic widths.
 */
(() => {
  const app = window.app;
  const EDGE = 5; // px around a border that grab it
  const MIN = 48; // smallest column width while dragging

  const guide = document.createElement('div');
  guide.className = 'col-guide';
  guide.hidden = true;
  document.body.append(guide);

  let hover = null; // { table, mdIndex, col }
  let drag = null;

  /** Which Markdown table a rendered <table> is, or null if it can't be resized. */
  function locate(table) {
    const viewer = document.getElementById('viewer');
    if (viewer.contains(table)) {
      const contents = table.closest('.toastui-editor-contents');
      return contents ? [...contents.querySelectorAll('table')].indexOf(table) : null;
    }
    // In the editors only top-level tables (direct children of the editor) are addressable.
    const pm = table.parentElement;
    if (!pm || !pm.classList.contains('ProseMirror') || !pm.closest('.toastui-editor-ww-container')) return null;
    const top = [...pm.children].filter((n) => n.tagName === 'TABLE').indexOf(table);
    const t = window.mdUtil.parseTables(app.getMarkdown()).find((x) => x.topIndex === top);
    return t ? t.index : null;
  }

  function hitTest(e) {
    const cell = e.target.closest && e.target.closest('th, td');
    if (!cell) return null;
    const table = cell.closest('table');
    const row = cell.parentElement;
    if (!table || !row) return null;
    const r = cell.getBoundingClientRect();
    let col = null;
    if (Math.abs(e.clientX - r.right) <= EDGE && cell.cellIndex < row.cells.length - 1) col = cell.cellIndex;
    else if (Math.abs(e.clientX - r.left) <= EDGE && cell.cellIndex > 0) col = cell.cellIndex - 1;
    if (col === null) return null;
    const mdIndex = locate(table);
    return mdIndex === null || mdIndex < 0 ? null : { table, mdIndex, col };
  }

  function showGuide(table, col) {
    const first = table.rows[0];
    if (!first || !first.cells[col]) return;
    const t = table.getBoundingClientRect();
    const x = first.cells[col].getBoundingClientRect().right;
    guide.style.left = `${x - 1}px`;
    guide.style.top = `${t.top}px`;
    guide.style.height = `${t.height}px`;
    guide.hidden = false;
  }

  function setHover(next) {
    hover = next;
    document.body.classList.toggle('col-resize-hover', !!hover);
    if (hover) showGuide(hover.table, hover.col);
    else if (!drag) guide.hidden = true;
  }

  const inScope = (el) => el && el.closest && el.closest('#viewer, #editor .toastui-editor-ww-container, #editor-rich');

  document.addEventListener('pointermove', (e) => {
    if (drag) return;
    setHover(inScope(e.target) ? hitTest(e) : null);
  }, true);

  document.addEventListener('pointerdown', (e) => {
    if (!hover || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const cells = [...hover.table.rows[0].cells];
    const widths = cells.map((c) => c.getBoundingClientRect().width);
    drag = { ...hover, startX: e.clientX, widths, total: widths.reduce((a, b) => a + b, 0), ratios: null };
    document.body.classList.add('col-resizing');
  }, true);

  // The editor must not see the press (it would start a text selection).
  document.addEventListener('mousedown', (e) => {
    if (drag || hover) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  window.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const { widths, col, total } = drag;
    const pair = widths[col] + widths[col + 1];
    const left = Math.min(Math.max(widths[col] + (e.clientX - drag.startX), MIN), pair - MIN);
    const next = [...widths];
    next[col] = left;
    next[col + 1] = pair - left;
    drag.ratios = next.map((w) => w / total);
    app.previewTableWidths(drag.mdIndex, drag.ratios);
    showGuide(drag.table, col);
  });

  window.addEventListener('pointerup', () => {
    if (!drag) return;
    const { mdIndex, ratios } = drag;
    drag = null;
    document.body.classList.remove('col-resizing');
    setHover(null); // the next pointer move decides again
    guide.hidden = true;
    if (ratios) app.setTableWidths(mdIndex, ratios);
    else app.previewTableWidths(null);
  });

  document.addEventListener('dblclick', (e) => {
    const hit = inScope(e.target) && hitTest(e);
    if (!hit) return;
    e.preventDefault();
    e.stopPropagation();
    app.setTableWidths(hit.mdIndex, null);
    app.showBanner('Spaltenbreiten zurückgesetzt – die Tabelle passt sich wieder dem Inhalt an.', [], { timeout: 3000 });
  }, true);
})();
