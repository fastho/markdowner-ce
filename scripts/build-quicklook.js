// Builds the Quick Look extension (preview of Markdown files with the space bar in Finder):
// build/quicklook/MarkdownerQuickLook.appex. scripts/after-sign.js puts it into the app.
//
// Needs Apple's Swift compiler (Xcode or the Command Line Tools: xcode-select --install).
const esbuild = require('esbuild');
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const PRISM_LANGUAGES = require('./prism-languages');

const root = path.join(__dirname, '..');
const src = path.join(root, 'quicklook');
const pkg = require(path.join(root, 'package.json'));
const NAME = 'MarkdownerQuickLook';
const appex = path.join(root, 'build', 'quicklook', `${NAME}.appex`);
const BUILD = path.join(root, 'build', 'quicklook');
const contents = path.join(appex, 'Contents');
const resources = path.join(contents, 'Resources');
const MIN_MACOS = '12.0';

// Toast UI keeps its Markdown parser and HTML renderer internal; export them for render.js.
// The editor parts of the bundle only need these stand-ins to load (they are never used).
const exposeToastParser = {
  name: 'expose-toast-parser',
  setup(build) {
    build.onLoad({ filter: /@toast-ui[\\/]editor[\\/]dist[\\/]esm[\\/]index\.js$/ }, (args) => {
      const source = fs.readFileSync(args.path, 'utf8');
      for (const name of ['var Parser =', 'var Renderer =', 'function getHTMLRenderConvertors(']) {
        if (!source.includes(name)) throw new Error(`Toast UI: „${name}“ nicht gefunden – Quick Look prüfen!`);
      }
      return {
        contents: `${source}\nexport { Parser as __Parser, Renderer as __Renderer, getHTMLRenderConvertors as __getHTMLRenderConvertors };`,
        loader: 'js',
        resolveDir: path.dirname(args.path),
      };
    });
  },
};
const BROWSER_STANDINS = `var window = globalThis, self = globalThis;
var navigator = { userAgent: '', platform: 'MacIntel', language: 'de' };
var Element = function Element() {};
var console = globalThis.console || { log() {}, warn() {}, error() {} };`;

/** KaTeX stylesheet with its fonts embedded (Quick Look pages may not load files). */
function katexCss() {
  const dist = path.join(root, 'node_modules', 'katex', 'dist');
  const css = fs.readFileSync(path.join(dist, 'katex.min.css'), 'utf8');
  // Keep only the woff2 sources; every macOS version that runs Markdowner reads them.
  return css.replace(/src:([^;}]+)/g, (_m, sources) => {
    const woff2 = sources.match(/url\((fonts\/[^)]+\.woff2)\)/);
    if (!woff2) return `src:${sources}`;
    const data = fs.readFileSync(path.join(dist, woff2[1])).toString('base64');
    return `src:url(data:font/woff2;base64,${data}) format("woff2")`;
  });
}

function infoPlist() {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key><string>de</string>
	<key>CFBundleDisplayName</key><string>Markdowner Quick Look</string>
	<key>CFBundleExecutable</key><string>${NAME}</string>
	<key>CFBundleIdentifier</key><string>${esc(pkg.build.appId)}.quicklook</string>
	<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
	<key>CFBundleName</key><string>${NAME}</string>
	<key>CFBundlePackageType</key><string>XPC!</string>
	<key>CFBundleShortVersionString</key><string>${esc(pkg.version)}</string>
	<key>CFBundleVersion</key><string>${esc(pkg.version)}</string>
	<key>CFBundleSupportedPlatforms</key><array><string>MacOSX</string></array>
	<key>LSMinimumSystemVersion</key><string>${MIN_MACOS}</string>
	<key>NSHumanReadableCopyright</key><string>${esc(pkg.build.copyright)}</string>
	<key>NSExtension</key>
	<dict>
		<key>NSExtensionPointIdentifier</key><string>com.apple.quicklook.preview</string>
		<key>NSExtensionPrincipalClass</key><string>PreviewProvider</string>
		<key>NSExtensionAttributes</key>
		<dict>
			<key>QLIsDataBasedPreview</key><true/>
			<key>QLSupportsSearchableItems</key><false/>
			<key>QLSupportedContentTypes</key>
			<array>
				<string>net.daringfireball.markdown</string>
			</array>
		</dict>
	</dict>
</dict>
</plist>
`;
}

async function main() {
  fs.rmSync(appex, { recursive: true, force: true });
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(resources, { recursive: true });

  // 1) render.js: Toast UI parser + Prism + KaTeX + the app's markdown-utils.js.
  await esbuild.build({
    stdin: {
      contents: `
        import 'prismjs';
        ${PRISM_LANGUAGES.map((l) => `import 'prismjs/components/prism-${l}';`).join('\n')}
        import './quicklook/render.js';
      `,
      resolveDir: root,
    },
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'safari15',
    banner: { js: BROWSER_STANDINS },
    outfile: path.join(resources, 'render.js'),
    plugins: [exposeToastParser],
    logLevel: 'warning',
  });

  // 2) Stylesheets.
  fs.copyFileSync(path.join(src, 'preview.css'), path.join(resources, 'preview.css'));
  fs.writeFileSync(path.join(resources, 'katex.css'), katexCss());

  // 3) The extension binary: one for Apple Silicon and one for Intel, joined into a
  //    universal binary, so the same extension fits both builds of the app.
  const sdk = execFileSync('xcrun', ['--show-sdk-path', '--sdk', 'macosx'], { encoding: 'utf8' }).trim();
  const slices = [];
  try {
    for (const arch of ['arm64', 'x86_64']) {
      const out = path.join(BUILD, `${NAME}-${arch}`);
      execFileSync('xcrun', [
        'swiftc', '-O',
        '-parse-as-library',
        '-application-extension',
        '-module-name', NAME,
        '-target', `${arch}-apple-macos${MIN_MACOS}`,
        '-sdk', sdk,
        '-Xlinker', '-e', '-Xlinker', '_NSExtensionMain',
        path.join(src, 'PreviewProvider.swift'),
        '-o', out,
      ], { stdio: 'inherit' });
      slices.push(out);
    }
    execFileSync('lipo', ['-create', ...slices, '-output', path.join(contents, 'MacOS', NAME)], { stdio: 'inherit' });
  } catch (err) {
    console.error('\n✖ Quick Look: Swift-Compiler fehlt oder Fehler beim Übersetzen.');
    console.error('  Apple-Entwicklerwerkzeuge installieren: xcode-select --install\n');
    process.exit(1);
  } finally {
    slices.forEach((f) => fs.rmSync(f, { force: true }));
  }

  fs.writeFileSync(path.join(contents, 'Info.plist'), infoPlist());

  // 4) Ad-hoc signature with sandbox entitlements (signed again after packaging).
  execFileSync('codesign', [
    '--force', '--sign', '-', '--timestamp=none',
    '--entitlements', path.join(src, 'Entitlements.plist'),
    appex,
  ], { stdio: 'inherit' });
  console.log(`  Quick Look: ${path.relative(root, appex)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
