/*
 * Pure Markdown helpers shared by the renderer modules (no DOM editing state):
 * headings + GitHub-style anchors, math preparation, and table column widths stored in the
 * separator row. Also used by the Quick Look extension (no DOM there, only at call time).
 *
 * Column widths: Markdown has no widths, but the separator row's dash counts may differ
 * (| --- | ---------- |). Pandoc reads them as relative widths; GitHub ignores them, so the
 * file stays standard Markdown. All-equal dashes mean "automatic width".
 */
(() => {
  // ---------- shared line scanning ----------
  /** Index of the first line after a leading front matter block (--- … ---), else 0. */
  function bodyStart(lines) {
    if (lines[0] !== '---') return 0;
    const end = lines.indexOf('---', 1);
    return end > 0 ? end + 1 : 0;
  }

  /** Calls fn(line, index) for every line outside front matter and fenced code blocks. */
  function eachProseLine(lines, fn) {
    let fence = null;
    for (let i = bodyStart(lines); i < lines.length; i++) {
      const line = lines[i];
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        if (!fence) fence = fenceMatch[1];
        else if (fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null;
        continue;
      }
      if (fence) continue;
      const skip = fn(line, i);
      if (typeof skip === 'number') i = skip;
    }
  }

  // ---------- headings ----------
  const stripInline = (text) => text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|~~|`)(.+?)\1/g, '$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!|])/g, '$1');

  /** GitHub-style anchor: lower case, punctuation removed, spaces to hyphens. */
  function slug(text) {
    return text.trim().toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
      .replace(/\s/g, '-');
  }

  /** Returns a function that slugs and de-duplicates like GitHub (abc, abc-1, abc-2). */
  function slugger() {
    const seen = new Map();
    return (text) => {
      const base = slug(text);
      const n = seen.get(base) || 0;
      seen.set(base, n + 1);
      return n ? `${base}-${n}` : base;
    };
  }

  /** Headings with level, plain text, source line and anchor. */
  function parseHeadings(markdown) {
    const lines = markdown.split('\n');
    const headings = [];
    eachProseLine(lines, (line, i) => {
      const atx = line.match(/^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+\s*)?$/);
      if (atx && atx[2].trim()) {
        headings.push({ level: atx[1].length, raw: atx[2].trim(), line: i });
        return undefined;
      }
      // Setext: a text line underlined with === or ---.
      const next = lines[i + 1];
      if (next !== undefined && line.trim() && !/^\s*([-*+>]|\d+[.)]|\|)/.test(line)) {
        if (/^\s{0,3}=+\s*$/.test(next)) {
          headings.push({ level: 1, raw: line.trim(), line: i });
          return i + 1;
        }
        if (/^\s{0,3}-+\s*$/.test(next) && (i === 0 || !lines[i - 1].trim())) {
          headings.push({ level: 2, raw: line.trim(), line: i });
          return i + 1;
        }
      }
      return undefined;
    });
    const nextSlug = slugger();
    return headings.map((h) => {
      const text = stripInline(h.raw);
      return { ...h, text, slug: nextSlug(text) };
    });
  }

  /** Gives every heading inside root an id (for anchors in the viewer and exports). */
  function addHeadingIds(root) {
    const nextSlug = slugger();
    root.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((h) => {
      if (!h.id) h.id = nextSlug(h.textContent);
    });
  }

  // ---------- math ----------
  // Math is protected from the Markdown parser (which would eat backslashes and treat
  // underscores as emphasis) by rewriting it before rendering:
  //   $$ … $$ blocks  ->  ```math fences
  //   inline $…$      ->  `$…$` code spans (Pandoc rule: no space inside, no digit after)
  const INLINE_DOLLAR = /(^|[^\\$\w])\$(?=\S)([^$\n]*?\S)\$(?![\d$])/g;

  function prepareMarkdown(markdown) {
    const lines = markdown.split('\n');
    const start = bodyStart(lines);
    const out = lines.slice(0, start);
    let fence = null;
    for (let i = start; i < lines.length; i++) {
      const line = lines[i];
      const fenceMatch = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (fenceMatch) {
        if (!fence) fence = fenceMatch[1];
        else if (fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null;
        out.push(line);
        continue;
      }
      if (fence) { out.push(line); continue; }
      const t = line.trim();
      const oneLine = t.match(/^\$\$(.+)\$\$$/);
      if (oneLine) { out.push('```math', oneLine[1].trim(), '```'); continue; }
      if (t.startsWith('$$')) {
        const end = lines.findIndex((l, j) => j > i && l.trim().endsWith('$$'));
        if (end > 0) {
          const body = [t.slice(2), ...lines.slice(i + 1, end), lines[end].trim().slice(0, -2)]
            .filter((l) => l.trim());
          out.push('```math', ...body, '```');
          i = end;
          continue;
        }
      }
      // Inline math, leaving existing code spans alone.
      out.push(line.split(/(`+[^`]*`+)/).map((part, k) => (k % 2 ? part
        : part.replace(INLINE_DOLLAR, (_m, pre, tex) => `${pre}\`$${tex}$\``))).join(''));
    }
    return out.join('\n');
  }

  // ---------- tables ----------
  /** Cells of a table row; respects \| escapes and pipes inside `code`. */
  function splitRow(line) {
    let s = line.trim().replace(/^>\s?/, '').trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    let inCode = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === '\\' && s[i + 1] === '|') { cur += '\\|'; i++; continue; }
      if (c === '`') inCode = !inCode;
      if (c === '|' && !inCode) { cells.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }

  const SEP_CELL = /^:?-+:?$/;
  const isAuto = (dashes) => dashes.every((d) => d === dashes[0]);

  /**
   * Tables in document order:
   * { index, topIndex, header, sep, end, cols, dashes, aligns, key, ratios|null, prefix }
   * topIndex counts only tables that start at the top level (not inside lists or quotes).
   */
  function parseTables(markdown) {
    const lines = markdown.split('\n');
    const tables = [];
    const keyCount = new Map();
    eachProseLine(lines, (line, i) => {
      const sepLine = lines[i + 1];
      if (sepLine === undefined || !line.includes('|') || !sepLine.includes('-')) return undefined;
      if (!/^[\s>]*[|:\-\s]+$/.test(sepLine)) return undefined;
      const sepCells = splitRow(sepLine);
      if (!sepCells.length || !sepCells.every((c) => SEP_CELL.test(c))) return undefined;
      const headerCells = splitRow(line);
      if (headerCells.length !== sepCells.length) return undefined;

      let end = i + 2;
      while (end < lines.length && lines[end].trim() && lines[end].includes('|')) end++;
      const dashes = sepCells.map((c) => c.replace(/:/g, '').length);
      const aligns = sepCells.map((c) => {
        if (c.startsWith(':') && c.endsWith(':')) return 'center';
        if (c.endsWith(':')) return 'right';
        if (c.startsWith(':')) return 'left';
        return null;
      });
      const baseKey = headerCells.join('|').toLowerCase();
      const occurrence = keyCount.get(baseKey) || 0;
      keyCount.set(baseKey, occurrence + 1);
      const sum = dashes.reduce((a, b) => a + b, 0);
      tables.push({
        index: tables.length,
        // Top level = starts in column 0; indented tables belong to lists, "> " ones to quotes.
        topLevel: /^[^\s>]/.test(line),
        header: i,
        sep: i + 1,
        end: end - 1,
        cols: sepCells.length,
        dashes,
        aligns,
        key: `${baseKey}#${occurrence}`,
        ratios: isAuto(dashes) ? null : dashes.map((d) => d / sum),
        prefix: sepLine.match(/^[\s>]*/)[0],
      });
      return end - 1;
    });
    let top = 0;
    tables.forEach((t) => { t.topIndex = t.topLevel ? top++ : null; });
    return tables;
  }

  function formatSeparator(prefix, aligns, dashes) {
    const cells = aligns.map((a, j) => {
      const d = '-'.repeat(Math.max(3, dashes[j]));
      if (a === 'center') return `:${d}:`;
      if (a === 'right') return `${d}:`;
      if (a === 'left') return `:${d}`;
      return d;
    });
    return `${prefix}| ${cells.join(' | ')} |`;
  }

  /** Relative widths (summing to 1) → dash counts; at least 3 dashes per column. */
  function ratiosToDashes(ratios) {
    const total = Math.max(12, ratios.length * 8);
    return ratios.map((r) => Math.max(3, Math.round(r * total)));
  }

  /** Replace the separator row of table `index`; dashes = null means automatic width. */
  function setSeparator(markdown, index, dashes) {
    const t = parseTables(markdown)[index];
    if (!t) return markdown;
    const lines = markdown.split('\n');
    lines[t.sep] = formatSeparator(t.prefix, t.aligns, dashes || t.dashes.map(() => 3));
    return lines.join('\n');
  }

  /** Remember the widths of all tables: { byKey: Map, list: [] } of { cols, dashes|null }. */
  function widthMemory(markdown) {
    const byKey = new Map();
    const list = parseTables(markdown).map((t) => {
      const entry = { cols: t.cols, dashes: t.ratios ? t.dashes : null };
      byKey.set(t.key, entry);
      return entry;
    });
    return { byKey, list };
  }

  /**
   * Toast UI rewrites separator rows (dashes = content width) when it serializes the
   * WYSIWYG document. Put the remembered widths back; unknown tables become automatic.
   */
  function applyWidthMemory(markdown, memory) {
    if (!memory) return markdown;
    const tables = parseTables(markdown);
    if (!tables.length) return markdown;
    const lines = markdown.split('\n');
    let changed = false;
    for (const t of tables) {
      let entry = memory.byKey.get(t.key);
      if (!entry && memory.list[t.index] && memory.list[t.index].cols === t.cols) entry = memory.list[t.index];
      const dashes = entry && entry.cols === t.cols && entry.dashes ? entry.dashes : t.dashes.map(() => 3);
      const next = formatSeparator(t.prefix, t.aligns, dashes);
      if (lines[t.sep] !== next) {
        lines[t.sep] = next;
        changed = true;
      }
    }
    return changed ? lines.join('\n') : markdown;
  }

  /** Fixed column widths via <colgroup> for static HTML (viewer, exports). */
  function applyColgroups(root, tables) {
    const domTables = root.querySelectorAll('table');
    tables.forEach((t) => {
      const el = domTables[t.index];
      if (!el) return;
      el.querySelectorAll('colgroup.md-cols').forEach((c) => c.remove());
      if (!t.ratios) {
        el.style.removeProperty('table-layout');
        el.style.removeProperty('width');
        return;
      }
      el.style.tableLayout = 'fixed';
      el.style.width = '100%';
      const group = document.createElement('colgroup');
      group.className = 'md-cols';
      t.ratios.forEach((r) => {
        const col = document.createElement('col');
        col.style.width = `${(r * 100).toFixed(2)}%`;
        group.append(col);
      });
      el.prepend(group);
    });
  }

  /**
   * CSS for tables inside a ProseMirror editor, whose DOM must not be touched.
   * Only top-level tables (direct children of .ProseMirror) can be addressed.
   */
  function editorWidthCss(scope, tables) {
    return tables.filter((t) => t.ratios && t.topIndex !== null).map((t) => {
      const sel = `${scope} .ProseMirror > table:nth-of-type(${t.topIndex + 1})`;
      const cols = t.ratios.map((r, j) => `${sel} tr > :nth-child(${j + 1}) { width: ${(r * 100).toFixed(2)}% !important; }`);
      return [`${sel} { table-layout: fixed !important; width: 100% !important; }`, ...cols].join('\n');
    }).join('\n');
  }

  window.mdUtil = {
    slug,
    slugger,
    prepareMarkdown,
    stripInline,
    parseHeadings,
    addHeadingIds,
    splitRow,
    parseTables,
    ratiosToDashes,
    setSeparator,
    widthMemory,
    applyWidthMemory,
    applyColgroups,
    editorWidthCss,
  };
})();
