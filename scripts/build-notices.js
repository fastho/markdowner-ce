// Writes src/help/Lizenzen.md: Markdowner's own license (GPL-3.0-or-later) plus the
// licenses of all third-party code that ships inside the app (bundled into
// src/renderer/vendor/ or the Electron runtime). Run as part of build:vendor.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const edition = require(path.join(root, 'src', 'edition.json'));

// What ends up in the app: see scripts/build-vendor.js.
const ROOTS = [
  '@toast-ui/editor',
  '@toast-ui/editor-plugin-code-syntax-highlight',
  'prismjs',
  'prosemirror-state',
  'dompurify',
  'katex',
  'mermaid',
  'electron',
];

function findPackageDir(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

const seen = new Map(); // "name@version" -> info
function collect(name, fromDir) {
  const dir = findPackageDir(name, fromDir);
  if (!dir) return;
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const key = `${meta.name}@${meta.version}`;
  if (seen.has(key)) return;
  const licenseFile = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
  const text = licenseFile ? fs.readFileSync(path.join(dir, licenseFile), 'utf8').trim() : '';
  let license = typeof meta.license === 'string' ? meta.license : (meta.license && meta.license.type) || '';
  if (!license && /^\s*(the )?mit license/i.test(text)) license = 'MIT';
  seen.set(key, {
    name: meta.name,
    version: meta.version,
    license: license || 'siehe Lizenztext',
    homepage: meta.homepage || (meta.repository && (meta.repository.url || meta.repository)) || '',
    text,
  });
  // Runtime dependencies only; electron's own deps are its download helpers, not shipped.
  if (meta.name === 'electron') return;
  for (const dep of Object.keys(meta.dependencies || {})) collect(dep, dir);
}
ROOTS.forEach((name) => collect(name, root));

const packages = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
const cleanUrl = (u) => String(u)
  .replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://')
  .replace(/^github:/, 'https://github.com/').replace(/^git@github\.com:/, 'https://github.com/');
const fence = (text) => {
  const ticks = text.includes('```') ? '````' : '```';
  return `${ticks}text\n${text}\n${ticks}`;
};

const out = [];
out.push('# Lizenzen und Hinweise', '');
out.push('## Markdowner', '');
// No version number here: this file is committed and must not change with every release
// (the version is shown in the About window).
out.push(`${edition.name}  `);
out.push(`${edition.copyright}`, '');
out.push('Markdowner ist freie Software: Du kannst es unter den Bedingungen der GNU General Public License, '
  + 'wie von der Free Software Foundation veröffentlicht, weitergeben und/oder verändern – entweder gemäß '
  + 'Version 3 der Lizenz oder (nach deiner Wahl) jeder späteren Version.', '');
out.push('Markdowner wird in der Hoffnung verbreitet, dass es nützlich ist, aber **ohne jede Gewährleistung** – '
  + 'sogar ohne die implizite Gewährleistung der Marktreife oder der Eignung für einen bestimmten Zweck. '
  + 'Details stehen in der GNU General Public License am Ende dieses Dokuments.', '');
if (edition.homepage) out.push(`Quellcode: ${edition.homepage}`, '');
out.push('## Verwendete Bausteine', '');
out.push('Markdowner enthält die folgenden Programme und Bibliotheken anderer Autorinnen und Autoren. '
  + 'Ihre Lizenztexte folgen weiter unten. Electron bringt zusätzlich Chromium und weitere Komponenten mit; '
  + 'deren Hinweise liegen im App-Paket in `LICENSES.chromium.html`.', '');
out.push('| Paket | Version | Lizenz |', '| --- | --- | --- |');
packages.forEach((p) => out.push(`| ${p.name} | ${p.version} | ${p.license} |`));
out.push('', '## Lizenztexte der Bausteine', '');
packages.forEach((p) => {
  out.push(`### ${p.name} ${p.version}`, '');
  if (p.homepage) out.push(cleanUrl(p.homepage), '');
  out.push(p.text ? fence(p.text) : `Lizenz: ${p.license} (kein Lizenztext im Paket enthalten).`, '');
});
out.push('## GNU General Public License, Version 3', '');
out.push(fence(fs.readFileSync(path.join(root, 'LICENSE'), 'utf8').trim()), '');

fs.writeFileSync(path.join(root, 'src', 'help', 'Lizenzen.md'), out.join('\n'));
console.log(`  Lizenzen.md: ${packages.length} Bausteine`);
