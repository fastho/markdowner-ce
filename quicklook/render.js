/*
 * Markdown → HTML for the Quick Look extension (Leertaste im Finder).
 *
 * Runs inside JavaScriptCore, without a DOM. It uses the same parser and HTML convertors as
 * Markdowner's Lesen mode (Toast UI), plus the app's own helpers (markdown-utils.js), so the
 * preview matches the app. Built by scripts/build-quicklook.js into a single script; the
 * Swift side calls MarkdownerQuickLook.render(markdown). The build registers the same Prism
 * languages as the app before this module runs.
 *
 * Differences to the app: images are named, not shown (see imagePlaceholder()); Mermaid needs
 * a browser and is shown as code with a hint. Raw HTML is cleaned like the app does it (see
 * cleanRawHtml()), and the page itself forbids scripts and remote loads (CSP).
 */
import {
  __Parser as Parser,
  __Renderer as Renderer,
  __getHTMLRenderConvertors as getHTMLRenderConvertors,
} from '@toast-ui/editor';
import Prism from 'prismjs';
import katex from 'katex';
import '../src/renderer/markdown-utils.js';

const { mdUtil } = globalThis;

const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
}[c]));

function safeDecode(url) {
  try { return decodeURIComponent(url); } catch { return url; }
}

const MATH_LANGS = ['math', 'latex', 'katex'];

// Quick Look gets access to the document only, not to files next to it or the internet
// (reading neighbours would make macOS ask for folder access). Name the image instead.
function imagePlaceholder(src, alt) {
  const name = safeDecode(src.replace(/[?#].*$/, '')).split('/').pop() || src;
  return `<span class="md-image" title="${escapeHtml(safeDecode(src))}">Bild: ${escapeHtml(alt || name)}</span>`;
}

// Tags the app's sanitizer drops – here removed with their content, like in Lesen mode.
const DROPPED_TAGS = 'script|style|iframe|frame|frameset|object|embed|applet|noscript|noembed|noframes'
  + '|template|textarea|title|xmp|plaintext|form|base|meta|link';
const DROPPED_BLOCK = new RegExp(`<(${DROPPED_TAGS})\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>`, 'gi');
const DROPPED_TAG = new RegExp(`<\\/?(?:${DROPPED_TAGS})\\b[^>]*>`, 'gi');
const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'));
  return m ? (m[1] ?? m[2] ?? m[3]) : '';
};
const unescapeAttr = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/**
 * Raw HTML from the document. Code and text are escaped by the renderer, so every real "<"
 * in the output belongs to a tag. Images written as HTML get the same placeholder as
 * Markdown images (inline data: images stay).
 */
function cleanRawHtml(html) {
  return html
    .replace(DROPPED_BLOCK, '')
    .replace(DROPPED_TAG, '')
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = unescapeAttr(attr(tag, 'src'));
      if (/^data:image\//i.test(src)) return tag;
      return imagePlaceholder(src, unescapeAttr(attr(tag, 'alt')));
    });
}

/** Returns { html, usesMath }. */
function render(markdown) {
  const tables = mdUtil.parseTables(markdown);
  const nextSlug = mdUtil.slugger();
  let tableIndex = 0;
  let usesMath = false;

  const custom = {
    // Front matter is metadata, not content.
    frontMatter(_node, { skipChildren }) {
      skipChildren();
      return null;
    },

    // Anchors like in the app, so #links inside the document work.
    heading(node, { entering, origin, getChildrenText }) {
      const result = origin();
      if (entering) result.attributes = { ...result.attributes, id: nextSlug(getChildrenText(node)) };
      return result;
    },

    // Stored column widths (dash counts in the separator row) → <colgroup>.
    table(_node, { entering, origin }) {
      const result = origin();
      if (!entering) return result;
      const t = tables[tableIndex++];
      if (!t || !t.ratios) return result;
      result.attributes = { ...result.attributes, style: 'table-layout:fixed;width:100%' };
      const cols = t.ratios.map((r) => `<col style="width:${(r * 100).toFixed(2)}%">`).join('');
      return [result, { type: 'html', content: `<colgroup>${cols}</colgroup>` }];
    },

    codeBlock(node, { origin }) {
      const lang = (node.info || '').trim().split(/\s+/)[0].toLowerCase();
      if (MATH_LANGS.includes(lang)) {
        usesMath = true;
        const math = katex.renderToString(node.literal, { displayMode: true, throwOnError: false });
        return { type: 'html', content: `<div class="md-math">${math}</div>\n` };
      }
      if (lang === 'mermaid') {
        return {
          type: 'html',
          content: '<figure class="md-mermaid"><figcaption>Mermaid-Diagramm – in Markdowner '
            + 'im Modus „Lesen“ als Grafik zu sehen</figcaption>'
            + `<pre><code>${escapeHtml(node.literal)}</code></pre></figure>\n`,
        };
      }
      const grammar = Prism.languages[lang];
      if (!grammar) return origin();
      const code = Prism.highlight(node.literal, grammar, lang);
      return {
        type: 'html',
        content: `<pre class="lang-${escapeHtml(lang)}"><code data-language="${escapeHtml(lang)}">${code}</code></pre>\n`,
      };
    },

    // `$…$` code spans are inline math (see mdUtil.prepareMarkdown).
    code(node, { origin }) {
      if (!/^\$[^$][\s\S]*\$$/.test(node.literal)) return origin();
      usesMath = true;
      const math = katex.renderToString(node.literal.slice(1, -1), { throwOnError: false });
      return { type: 'html', content: `<span class="md-math-inline">${math}</span>` };
    },

    image(node, context) {
      const result = context.origin();
      const src = node.destination || '';
      if (/^data:image\//i.test(src)) return result;
      return { type: 'html', content: imagePlaceholder(src, result.attributes.alt) };
    },
  };

  // Same options as Toast UI's viewer.
  const parser = new Parser({
    disallowedHtmlBlockTags: ['br', 'img'],
    disallowDeepHeading: true,
    frontMatter: true,
  });
  const renderer = new Renderer({
    gfm: true,
    nodeId: false,
    tagFilter: false, // cleanRawHtml() removes these tags completely, like the app
    convertors: getHTMLRenderConvertors(null, custom),
  });
  const html = cleanRawHtml(renderer.render(parser.parse(mdUtil.prepareMarkdown(markdown))));
  return { html, usesMath };
}

globalThis.MarkdownerQuickLook = {
  render: (markdown) => JSON.stringify(render(String(markdown))),
};
