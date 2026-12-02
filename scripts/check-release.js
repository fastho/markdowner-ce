// Runs before `npm run dist`: a shareable build (DMG/ZIP) must belong to a released version.
// Requires a clean working tree and the tag v<version> on the current commit.
// Create a release with: npm run release:patch | release:minor | release:major
const { execFileSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const { version } = require(path.join(root, 'package.json'));
const tag = `v${version}`;
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

function fail(message) {
  console.error(`\n✖ Kein Build: ${message}\n`);
  console.error('  Neue Version erstellen und bauen:');
  console.error('    npm run release:patch   – Fehlerbehebungen        (z. B. 1.2.3 → 1.2.4)');
  console.error('    npm run release:minor   – neue Funktionen         (z. B. 1.2.3 → 1.3.0)');
  console.error('    npm run release:major   – große Umbrüche          (z. B. 1.2.3 → 2.0.0)');
  console.error('  Nur zum lokalen Testen ohne Version: npm run dist:dir\n');
  process.exit(1);
}

let dirty;
let tagsHere;
try {
  // Draft release notes (community/notes/) are written after tagging; they don't block a build.
  dirty = git('status', '--porcelain', '--', '.', ':!community/notes');
  tagsHere = git('tag', '--points-at', 'HEAD').split('\n').filter(Boolean);
} catch (err) {
  fail(`Git ist nicht verfügbar (${err.message.split('\n')[0]}).`);
}

if (dirty) fail('Es gibt nicht committete Änderungen. Bitte zuerst committen.');
if (!tagsHere.includes(tag)) {
  fail(`Der aktuelle Commit trägt nicht das Tag ${tag} der Version ${version} aus package.json.`);
}
console.log(`✔ Release-Build für Version ${version} (${tag})`);
