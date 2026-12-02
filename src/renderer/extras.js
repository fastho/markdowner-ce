/* global toastui, katex, mermaid */
/*
 * Rendering extras for read-only output (Lesen mode, HTML/PDF export, print):
 * Mermaid diagrams (```mermaid) and math (```math, $$…$$, $…$).
 * Libraries are loaded on first use only.
 */
(() => {
  // Absolute vendor URL, resolved now: later a <base> tag points at the document's folder.
  const VENDOR = new URL('vendor/', document.currentScript.src).href;

  const loaded = new Map();
  function loadScript(file) {
    if (!loaded.has(file)) {
      loaded.set(file, new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = VENDOR + file;
        s.onload = resolve;
        s.onerror = () => reject(new Error(`${file} konnte nicht geladen werden`));
        document.head.append(s);
      }));
    }
    return loaded.get(file);
  }
  function loadStyle(file) {
    if (document.querySelector(`link[data-vendor="${file}"]`)) return;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = VENDOR + file;
    l.dataset.vendor = file;
    document.head.append(l);
  }

  const codeBlocks = (root, langs) => [...root.querySelectorAll('pre')].filter((pre) => {
    const code = pre.querySelector('code');
    const lang = (code?.dataset.language || pre.className.match(/lang-(\S+)/)?.[1] || '').toLowerCase();
    return langs.includes(lang);
  });

  // ---------- Mermaid ----------
  let diagramCounter = 0;
  async function renderMermaid(root, { dark }) {
    const blocks = codeBlocks(root, ['mermaid']);
    if (!blocks.length) return;
    await loadScript('mermaid.min.js');
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: dark ? 'dark' : 'default',
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--content-font') || undefined,
    });
    for (const pre of blocks) {
      const source = pre.textContent;
      const figure = document.createElement('div');
      figure.className = 'md-diagram';
      try {
        const { svg } = await mermaid.render(`md-diagram-${++diagramCounter}`, source);
        figure.innerHTML = svg;
      } catch (err) {
        figure.classList.add('md-render-error');
        figure.textContent = `Diagramm-Fehler: ${err.message || err}`;
        document.querySelectorAll(`#dmd-diagram-${diagramCounter}`).forEach((n) => n.remove());
      }
      pre.replaceWith(figure);
    }
  }

  // ---------- Math (KaTeX) ----------
  // Math is protected from the Markdown parser (which would eat backslashes and treat
  // underscores as emphasis) by rewriting it before rendering:
  //   $$ … $$ blocks  ->  ```math fences
  //   inline $…$      ->  `$…$` code spans (Pandoc rule: no space inside, no digit after)
  const INLINE_DOLLAR = /(^|[^\\$\w])\$(?=\S)([^$\n]*?\S)\$(?![\d$])/g;

  function prepareMarkdown(markdown) {
    const lines = markdown.split('\n');
    const out = [];
    let i = 0;
    if (lines[0] === '---') {
      const end = lines.indexOf('---', 1);
      if (end > 0) { out.push(...lines.slice(0, end + 1)); i = end + 1; }
    }
    let fence = null;
    for (; i < lines.length; i++) {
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

  async function renderMath(root) {
    const blocks = codeBlocks(root, ['math', 'latex', 'katex']);
    const inline = [...root.querySelectorAll('code')]
      .filter((c) => !c.closest('pre') && /^\$[^$][\s\S]*\$$/.test(c.textContent));
    if (!blocks.length && !inline.length) return;
    loadStyle('katex/katex.min.css');
    await loadScript('katex/katex.min.js');
    for (const pre of blocks) {
      const div = document.createElement('div');
      div.className = 'md-math';
      katex.render(pre.textContent, div, { displayMode: true, throwOnError: false });
      pre.replaceWith(div);
    }
    for (const code of inline) {
      const span = document.createElement('span');
      span.className = 'md-math-inline';
      katex.render(code.textContent.slice(1, -1), span, { throwOnError: false });
      code.replaceWith(span);
    }
  }

  async function enhance(root, { dark = false } = {}) {
    await Promise.all([
      renderMermaid(root, { dark }).catch((err) => console.warn(err)),
      renderMath(root).catch((err) => console.warn(err)),
    ]);
  }

  // ---------- standalone HTML (export, PDF, print) ----------
  const EXPORT_CSS = `
body{font:16px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;max-width:760px;margin:48px auto;padding:0 20px;color:#1f2328;background:#fff}
h1,h2,h3,h4,h5,h6{line-height:1.3;margin:1.4em 0 .6em}h1,h2{border-bottom:1px solid #d8dee4;padding-bottom:.3em}
code{font:.88em ui-monospace,SFMono-Regular,Menlo,monospace;background:#f2f4f7;padding:.15em .35em;border-radius:4px}
pre{background:#f6f8fa;padding:14px 16px;border-radius:8px;overflow:auto;line-height:1.5}pre code{background:none;padding:0}
blockquote{margin:0;padding:0 1em;color:#59636e;border-left:4px solid #d1d9e0}
table{border-collapse:collapse;margin:1em 0}th,td{border:1px solid #d1d9e0;padding:6px 12px}th{background:#f6f8fa}
img{max-width:100%}a{color:#0969da}hr{border:0;border-top:1px solid #d8dee4;margin:2em 0}
.task-list-item{list-style:none;position:relative}.task-list-item::before{content:"☐";position:absolute;left:-1.3em}.task-list-item.checked::before{content:"☑"}
.md-diagram{text-align:center;margin:1.2em 0}.md-diagram svg{max-width:100%;height:auto}.md-math{margin:1em 0;overflow-x:auto}
.token.comment,.token.prolog,.token.doctype,.token.cdata{color:#6e7781}.token.punctuation{color:#57606a}
.token.property,.token.tag,.token.boolean,.token.number,.token.constant,.token.symbol,.token.deleted{color:#0550ae}
.token.selector,.token.attr-name,.token.string,.token.char,.token.builtin,.token.inserted{color:#0a3069}
.token.operator,.token.entity,.token.url{color:#cf222e}.token.atrule,.token.attr-value,.token.keyword{color:#cf222e}
.token.function,.token.class-name{color:#8250df}.token.regex,.token.important,.token.variable{color:#953800}
@media print{body{margin:0;max-width:none}pre,blockquote,table,.md-diagram,img{break-inside:avoid}h1,h2,h3{break-after:avoid}}
`;
  const DARK_EXPORT_CSS = `@media (prefers-color-scheme:dark){body{background:#0d1117;color:#e6edf3}code,pre,th{background:#161b22}blockquote{color:#9198a1;border-color:#3d444d}th,td,h1,h2,hr{border-color:#3d444d}a{color:#4493f8}}`;

  const escapeHtml = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /**
   * Renders Markdown to a complete HTML document.
   * target 'file': portable export (KaTeX CSS from CDN, follows dark mode)
   * target 'print': for PDF/print (local KaTeX CSS, light only, <base> = document folder)
   */
  async function buildStandaloneHtml(markdown, { title, baseDir, target, plugins }) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-20000px;top:0;width:760px;visibility:hidden';
    document.body.append(host);
    const viewer = toastui.Editor.factory({
      el: host,
      viewer: true,
      usageStatistics: false,
      frontMatter: true,
      plugins,
      initialValue: prepareMarkdown(markdown),
    });
    try {
      await enhance(host, { dark: false });
      const contents = host.querySelector('.toastui-editor-contents') || host;
      // Anchors for internal links (#überschrift) and stored column widths.
      window.mdUtil.addHeadingIds(contents);
      window.mdUtil.applyColgroups(contents, window.mdUtil.parseTables(markdown));
      // Front matter is metadata, not content.
      contents.querySelectorAll('[data-front-matter]').forEach((n) => n.remove());
      const body = contents.innerHTML;
      const usesMath = body.includes('class="katex');
      const katexHref = target === 'print'
        ? `${VENDOR}katex/katex.min.css`
        : `https://cdn.jsdelivr.net/npm/katex@${window.katex ? katex.version : '0.16.22'}/dist/katex.min.css`;
      const base = target === 'print' && baseDir ? `<base href="${encodeURI(`file://${baseDir.replace(/\\/g, '/')}/`)}">` : '';
      return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
${base}<title>${escapeHtml(title)}</title>
${usesMath ? `<link rel="stylesheet" href="${katexHref}">` : ''}
<style>${EXPORT_CSS}${target === 'print' ? '' : DARK_EXPORT_CSS}</style>
</head><body>
${body}
</body></html>`;
    } finally {
      viewer.destroy();
      host.remove();
    }
  }

  window.extras = { enhance, prepareMarkdown, buildStandaloneHtml };
})();
