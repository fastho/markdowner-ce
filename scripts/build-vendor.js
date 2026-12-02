// Builds everything the renderer loads from third-party packages into src/renderer/vendor/,
// so the packaged app needs no node_modules at runtime.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const nm = (...p) => path.join(root, 'node_modules', ...p);
const out = path.join(root, 'src', 'renderer', 'vendor');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const PRISM_LANGUAGES = [
  'markup-templating', 'clike', 'c', 'cpp', 'csharp', 'java', 'kotlin', 'swift', 'go', 'rust',
  'python', 'ruby', 'php', 'typescript', 'jsx', 'tsx', 'json', 'yaml', 'toml', 'ini', 'sql',
  'bash', 'powershell', 'docker', 'diff', 'markdown', 'graphql', 'scss', 'lua', 'r',
];

// Toast UI ships its own copy of DOMPurify 2.3.3 (2021) inlined in its bundle and calls it
// directly in several places (rendering, HTML blocks, paste) – the customHTMLSanitizer option
// covers only some of them. Swap that copy for the project's current DOMPurify, so every
// sanitize call uses it with Toast UI's unchanged rules.
const MODERN_PURIFY = require.resolve('dompurify', { paths: [root] });
const swapToastPurify = {
  name: 'swap-toast-dompurify',
  setup(build) {
    build.onLoad({ filter: /@toast-ui[\\/]editor[\\/]dist[\\/]esm[\\/]index\.js$/ }, (args) => {
      const source = fs.readFileSync(args.path, 'utf8');
      const marker = 'var purify = createDOMPurify();';
      if (!source.includes(marker)) {
        throw new Error('Toast UI: eingebautes DOMPurify nicht gefunden – Austausch prüfen!');
      }
      return {
        contents: `import __modernDOMPurify from ${JSON.stringify(MODERN_PURIFY)};\n`
          + source.replace(marker, 'var purify = __modernDOMPurify;'),
        loader: 'js',
        resolveDir: path.dirname(args.path),
      };
    });
  },
};

async function main() {
// 1) Toast UI Editor + syntax highlighting + ProseMirror helpers used by search/replace.
await esbuild.build({
  stdin: {
    contents: `
      import Editor from '@toast-ui/editor';
      import codeSyntaxHighlight from '@toast-ui/editor-plugin-code-syntax-highlight';
      import Prism from 'prismjs';
      ${PRISM_LANGUAGES.map((l) => `import 'prismjs/components/prism-${l}';`).join('\n')}
      import { TextSelection } from 'prosemirror-state';
      import DOMPurify from ${JSON.stringify(MODERN_PURIFY)};
      window.toastui = { Editor, codeSyntaxHighlight, Prism, TextSelection, DOMPurify };
    `,
    resolveDir: root,
  },
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'chrome120',
  outfile: path.join(out, 'toastui-editor.js'),
  logLevel: 'info',
  plugins: [swapToastPurify],
});

// 2) Static files: stylesheets, KaTeX (+fonts), Mermaid (loaded on demand).
const copies = [
  [nm('@toast-ui/editor/dist/toastui-editor.css'), 'toastui-editor.css'],
  [nm('@toast-ui/editor/dist/theme/toastui-editor-dark.css'), 'toastui-editor-dark.css'],
  [nm('@toast-ui/editor-plugin-code-syntax-highlight/dist/toastui-editor-plugin-code-syntax-highlight.css'), 'code-syntax-highlight.css'],
  [nm('katex/dist/katex.min.js'), 'katex/katex.min.js'],
  [nm('katex/dist/katex.min.css'), 'katex/katex.min.css'],
  [nm('katex/dist/fonts'), 'katex/fonts'],
  [nm('mermaid/dist/mermaid.min.js'), 'mermaid.min.js'],
];
for (const [from, to] of copies) {
  fs.cpSync(from, path.join(out, to), { recursive: true });
}
console.log(`  copied ${copies.length} vendor assets`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
