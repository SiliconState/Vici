// Builds everything into dist/: the extension, the canvas for any browser, and the one-file program for a machine that stays on.
//   node build.mjs          build
//   node build.mjs --desktop   also make downloads from the Node 22.22.1 releases unpacked in dist/node
//   node build.mjs --tiny   also build the small machine (tiny/), which needs Rust
//   node build.mjs --tiny=all   and for every kind of Linux device, each as one file that needs nothing else
//   node build.mjs --pin    take a new Wasm Spindle from its own repository (SPINDLE=path) and write down exactly what it is
import esbuild from 'esbuild'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { FRAME_CSP, FRAME_HEADERS, HOST_FILE, PAGE_CSP, vercelFile } from './src/extension/sealed.mjs'; import { manifestFrom } from './src/extension/manifest.mjs'; import { GET, HOUSE, NAME, SITE, SOURCE, VERSION } from './src/name.mjs'; import { DOWNLOADS, RELEASE, SEALED, at as fileAt } from './src/web/downloads.mjs'; import { FONTS, facesOf } from './src/canvas/fonts.mjs'; import { inNode, inPage, inTiny, licenses } from './licenses.mjs'; import { nodeLicense, version as nodeVersion } from './desktop/node.mjs'; import { dressOf, varsOf } from './src/canvas/theme.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), at = (...p) => path.join(here, ...p), out = at(process.env.OUT ?? 'dist'), vendor = at('vendor/wasm-spindle'), lock = at('vendor/wasm-spindle.lock.json');
const files = (dir, under = '') => fs.readdirSync(path.join(dir, under), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, path.join(under, e.name)) : [path.join(under, e.name)])).sort(), hash = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

if (process.argv.includes('--pin')) {
  const from = process.env.SPINDLE ?? path.join(os.homedir(), 'Projects/SiliconState/Wasm/wasm-linux/out/browser-install'); fs.rmSync(vendor, { recursive: true, force: true }); fs.cpSync(from, vendor, { recursive: true });
  fs.writeFileSync(lock, JSON.stringify({ version: JSON.parse(fs.readFileSync(path.join(vendor, 'manifest.json'))).version, files: Object.fromEntries(files(vendor).map((f) => [f, hash(path.join(vendor, f))])) }, null, 1) + '\n');
}
if (!fs.existsSync(lock)) throw Error('There is no Wasm Spindle here yet: run  node build.mjs --pin');
const pinned = JSON.parse(fs.readFileSync(lock)), wrong = files(vendor).filter((f) => pinned.files[f] !== hash(path.join(vendor, f))), gone = Object.keys(pinned.files).filter((f) => !fs.existsSync(path.join(vendor, f))); if (wrong.length || gone.length) throw Error(`Wasm Spindle is not the one written down: ${[...wrong, ...gone].slice(0, 5).join(', ')}`);

// --- what goes where
const small = { bundle: true, minify: !process.argv.includes('--plain'), target: 'es2022', charset: 'utf8', legalComments: 'none', loader: { '.html': 'text' }, logLevel: 'warning' };
/** Lines are long here, so a comment put into the middle of one takes what follows out of the program without a word. That has happened twice. */
const HIDDEN = /(?:^|[\s;{}()])\/\/ .*?\b(?:(?:const|let) [\w$[{].*?=|(?:if|for|while) \(|return [\w$!([{]).*[;})]\s*$/, sources = (dir) => fs.readdirSync(at(dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.m?js$/.test(e.name) ? [`${dir}/${e.name}`] : [])), hidden = ['src', 'desktop'].flatMap(sources).flatMap((f) => fs.readFileSync(at(f), 'utf8').split('\n').flatMap((l, i) => (HIDDEN.test(l) ? [`${f}:${i + 1}`] : [])));
if (hidden.length) { console.error(`Not built: a comment hides code at ${hidden.join(', ')}.`); process.exit(1); }
/** What the bundler only warns of, such as one name given twice, is a mistake here. */
const bundle = async (o) => { const done = await esbuild.build(o); if (done.warnings.length) { console.error('Not built: see the warnings above.'); process.exit(1); } return done; };
/** The typeface, written into the page of a sealed tool: it can fetch nothing, not even that. */
const inFrames = facesOf((f) => 'data:font/woff2;base64,' + fs.readFileSync(at('src/canvas/fonts', f)).toString('base64'));
const runtime = (await bundle({ ...small, entryPoints: [at('src/canvas/runtime.js')], write: false, format: 'iife', plugins: [{ name: 'faces', setup(b) { b.onResolve({ filter: /^font-faces$/ }, (a) => ({ path: a.path, namespace: 'faces' })); b.onLoad({ filter: /.*/, namespace: 'faces' }, () => ({ contents: inFrames, loader: 'text' })); } }] })).outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script');
const frame = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script>${runtime}</script>`; // the machine that serves it adds the rest of the seal as headers; if one did not, this much holds anyway
const power = (await bundle({ ...small, entryPoints: [at('src/home/power-page.js')], write: false, format: 'esm' })).outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script'); // the page a machine works in for others
const frameUrl = 'frame.html?' + createHash('sha256').update(frame + JSON.stringify(FRAME_HEADERS)).digest('hex').slice(0, 12); // named after what is in it, so a browser may keep it for good
const given = (webFiles = []) => ({ name: 'given', setup(b) {
  b.onResolve({ filter: /^spindle\// }, (a) => ({ path: './' + a.path.slice(8), external: true })); // Wasm Spindle's own files stay files of their own
  b.onResolve({ filter: /^(runtime-text|web-files|frame-url|kept-files|power-text|frame-text)$/ }, (a) => ({ path: a.path, namespace: 'given' })); b.onLoad({ filter: /.*/, namespace: 'given' }, (a) => ({ 'runtime-text': { contents: runtime, loader: 'text' }, 'power-text': { contents: power, loader: 'text' }, 'frame-text': { contents: frame, loader: 'text' }, 'frame-url': { contents: frameUrl, loader: 'text' }, 'kept-files': { contents: JSON.stringify(webFiles), loader: 'json' }, 'web-files': { contents: JSON.stringify(webFiles), loader: 'json' } })[a.path]);
} });
const fresh = (dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); return dir; }, page = fs.readFileSync(at('src/canvas/page.html'), 'utf8').replaceAll('%NAME%', NAME).replaceAll('%HOUSE%', HOUSE.name), put = (dir, name, text) => fs.writeFileSync(path.join(dir, name), text);
/** What every page needs before it runs: the styles with the colours of day and night, the typeface, and the few lines that settle which of the two it is. */
const common = async (dir) => { const css = `${facesOf((f) => 'fonts/' + f)}:root{${varsOf(null, false)}}:root[data-look=dark]{${varsOf(null, true)}}${fs.readFileSync(at('src/canvas/canvas.css'), 'utf8')}`; put(dir, 'canvas.css', esbuild.transformSync(css, { loader: 'css', minify: true }).code); await bundle({ ...small, entryPoints: { look: at('src/canvas/look-first.mjs') }, outdir: dir, format: 'iife' });
  fs.mkdirSync(path.join(dir, 'fonts'), { recursive: true }); for (const f of [...FONTS.map((x) => x[1]), 'OFL.txt']) fs.copyFileSync(at('src/canvas/fonts', f), path.join(dir, 'fonts', f)); fs.mkdirSync(path.join(dir, 'icons'), { recursive: true }); for (const f of fs.readdirSync(at('src/extension/icons'))) fs.copyFileSync(at('src/extension/icons', f), path.join(dir, 'icons', f)); };

/** What a chat or a search shows of the page. The picture and the address have to be whole addresses, so they are there once it is written down where the page stands. */
const aboutOf = (title, text, url, up = '') => [`<meta name="description" content="${text}">`, ...Object.entries({ 'og:type': 'website', 'og:site_name': NAME, 'og:title': title, 'og:description': text, ...(SITE && { 'og:url': url, 'og:image': SITE + '/card.jpg', 'og:image:width': 1200, 'og:image:height': 630, 'og:image:alt': 'A canvas with a board, a drawing and a vote on it' }) }).map(([k, v]) => `<meta property="${k}" content="${v}">`), '<meta name="twitter:card" content="summary_large_image">', `<link rel="apple-touch-icon" href="${up}icons/touch.png">`].join('\n'), about = aboutOf(`${NAME}: a canvas that becomes what you need`, 'Say what you want and it appears. It lives on your computer, and on those of the people you invite.', SITE + '/');
const DESK = dressOf(null, false).desk;
/** What stands in every page on the web, before all else. */
const again = `<script>${esbuild.transformSync(fs.readFileSync(at('src/web/again.js'), 'utf8'), { minify: true }).code.trim()}</script>`, mark = `'sha256-${createHash('sha256').update(again.slice(8, -9)).digest('base64')}'`; if (!PAGE_CSP.includes(mark)) throw Error(`src/web/again.js has changed. Its mark in src/extension/sealed.mjs and in tiny/src/http.rs has to be ${mark}`);
async function web() {
  const dir = fresh(path.join(out, 'web')); await bundle({ ...small, entryPoints: { canvas: at('src/web/main.mjs') }, outdir: dir, format: 'esm', splitting: true, chunkNames: 'part-[hash]', plugins: [given()] }); await common(dir); put(dir, 'index.html', page.replace('<title>', `${about}\n<title>`).replace('</title>', () => `</title>\n${again}`).replace('<meta name="viewport"', `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP.replace(" frame-ancestors 'none';", '')}">\n<meta name="viewport"`).replace('<link rel="icon"', '<link rel="manifest" href="app.webmanifest">\n<link rel="icon"')); for (const f of ['icon.svg', 'touch.png']) fs.copyFileSync(at('src/web', f), path.join(dir, 'icons', f)); // so a browser can install it as an app
  put(dir, 'app.webmanifest', JSON.stringify({ name: NAME, short_name: NAME, start_url: './', display: 'standalone', background_color: DESK, theme_color: DESK, icons: [{ src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: 'icons/icon-128.png', sizes: '128x128', type: 'image/png' }] }));
  put(dir, 'licenses.txt', licenses([['In the page', inPage()]])); put(dir, 'frame.html', frame); const keep = files(dir).filter((f) => !f.endsWith('.txt')).map((f) => f.replaceAll(path.sep, '/')).map((f) => (f === 'index.html' ? './' : f === 'frame.html' ? frameUrl : f));
  await bundle({ ...small, entryPoints: { offline: at('src/web/offline.mjs') }, outdir: dir, format: 'iife', define: { STAMP: JSON.stringify(createHash('sha256').update(files(dir).map((f) => hash(path.join(dir, f))).join()).digest('hex').slice(0, 12)) }, plugins: [given(keep)] });
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }, list = files(dir).map((f) => [f.replaceAll(path.sep, '/'), type[path.extname(f)], fs.readFileSync(path.join(dir, f)).toString('base64')]);
  await bundle({ ...small, target: 'node22', platform: 'node', entryPoints: [at('src/home/home.mjs')], outfile: path.join(out, 'home.mjs'), format: 'esm', plugins: [given(list)] }); fs.chmodSync(path.join(out, 'home.mjs'), 0o755);
  put(dir, '_headers', HOST_FILE); put(dir, 'vercel.json', vercelFile(SITE)); fs.copyFileSync(at('src/web/card.jpg'), path.join(dir, 'card.jpg')); await downloads(path.join(dir, 'get')); // for whoever puts this folder on the web
  if (process.argv.includes('--desktop')) { const whole = licenses([['In the page', inPage()], ['In the program', await node()]]); await (await import('./desktop/build.mjs')).desktop(out, { ...small, plugins: [given(list.map(([f, t, b]) => [f, t, f === 'licenses.txt' ? Buffer.from(whole).toString('base64') : b]))] }); }
}
/** The Node that the one-file programs are made from. */
const node = async () => inNode(nodeVersion, await nodeLicense(path.join(out, 'node')));
/** The page with the downloads. The rows stand in it from the start, so it also works where nothing runs. Its files are named from the top, because it is opened as /get as well as /get/. */
async function downloads(dir) {
  fs.mkdirSync(dir); const says = { '%CSP%': PAGE_CSP.replace(" frame-ancestors 'none';", ''), '%AGAIN%': again, '%ABOUT%': aboutOf(`${NAME} for your computer`, 'One file, with nothing else to install. For Windows, Mac and Linux, and as an extension for Chrome.', GET, '/'), '%NAME%': NAME, '%HOUSE%': HOUSE.name, '%SITE%': HOUSE.site, '%GET%': GET, '%SOURCE%': SOURCE, '%RELEASE%': RELEASE, '%VERSION%': VERSION, '%SUMS%': fileAt('SHA256SUMS.txt'),
    '%ROWS%': DOWNLOADS.map(([id, system, more, file, mb]) => `      <a href="${fileAt(file)}" data-id="${id}"><b>${system}</b><small>${more}</small><span>${mb} MB</span></a>`).join('\n'), '%SEALED%': SEALED.map(([what, file]) => `<a href="${fileAt(file)}">${what}</a>`).join(', ') };
  put(dir, 'index.html', fs.readFileSync(at('src/web/get.html'), 'utf8').replace(/%[A-Z]+%/g, (w) => says[w] ?? w)); put(dir, 'get.css', esbuild.transformSync(fs.readFileSync(at('src/web/get.css'), 'utf8'), { loader: 'css', minify: true }).code); await bundle({ ...small, entryPoints: { get: at('src/web/get.mjs') }, outdir: dir, format: 'esm' });
}
async function extension() {
  const dir = fresh(path.join(out, 'extension')); fs.cpSync(vendor, dir, { recursive: true }); for (const f of ['INSTALL.txt', 'build.json', 'manifest.json', 'engine.html']) fs.rmSync(path.join(dir, f), { force: true }); fs.rmSync(path.join(dir, 'icons'), { recursive: true }); for (const f of fs.readdirSync(path.join(vendor, 'icons'))) { fs.mkdirSync(path.join(dir, 'icons'), { recursive: true }); fs.copyFileSync(path.join(vendor, 'icons', f), path.join(dir, 'icons', f)); }
  await bundle({ ...small, entryPoints: { canvas: at('src/extension/main.mjs'), keeper: at('src/extension/keeper.mjs') }, outdir: dir, format: 'esm', splitting: true, chunkNames: 'part-[hash]', plugins: [given()] });
  await bundle({ ...small, entryPoints: { 'space-first': at('src/extension/first.mjs'), 'space-after': at('src/extension/after.mjs') }, outdir: dir, format: 'esm', plugins: [given()] }); await common(dir);
  put(dir, 'space-worker.js', "import './space-first.js';\nimport './background.js';\nimport './space-after.js';\n"); put(dir, 'canvas.html', page); put(dir, 'frame.html', '<!doctype html><title>Sealed</title>\n');
  put(dir, 'engine.html', `<!doctype html>\n<meta charset="utf-8">\n<title>${NAME}</title>\n<script type="module" src="engine.mjs"></script>\n<script type="module" src="keeper.js"></script>\n`);
  put(dir, 'licenses.txt', licenses([['In the canvas', inPage()]], 'Wasm Spindle, which is in this extension too, has a list of its own: THIRD-PARTY.md and the folder “licenses”.'));
  put(dir, 'manifest.json', JSON.stringify(manifestFrom(JSON.parse(fs.readFileSync(path.join(vendor, 'manifest.json'))), { name: NAME, version: VERSION }), null, 2) + '\n');
}
fs.mkdirSync(out, { recursive: true }); await Promise.all([web(), extension()]);
const TINY = [['x64', 'x86_64-unknown-linux-musl'], ['arm64', 'aarch64-unknown-linux-musl'], ['armv7', 'armv7-unknown-linux-musleabihf']];
if (process.argv.some((x) => /^--tiny(=all)?$/.test(x))) {
  const cargo = (more = [], env = {}) => execFileSync('cargo', ['build', '--release', '--quiet', ...more], { cwd: at('tiny'), stdio: 'inherit', env: { ...process.env, ...env } }); cargo(); fs.copyFileSync(at('tiny/target/release/holder'), path.join(out, 'holder'));
  if (process.argv.includes('--tiny=all')) for (const [name, target] of TINY) { // Rust's own linker does for all of them: no other compiler is needed
    try { cargo(['--target', target], { RUSTFLAGS: '-C linker=rust-lld -C target-feature=+crt-static' }); } catch { throw Error(`Could not build for ${name}. Is it there? rustup target add ${target}`); }
    fs.copyFileSync(at(`tiny/target/${target}/release/holder`), path.join(out, 'holder-linux-' + name));
  }
}
/** With everything that can be handed out, the list for all of it. */
if (process.argv.includes('--desktop') && process.argv.includes('--tiny=all')) put(out, 'licenses.txt', licenses([['In the page, the programs and the extension', inPage()], ['In the desktop programs', await node()], ['In the sealed machine', inTiny(TINY.map(([, target]) => target))]], 'The extension also has Wasm Spindle inside, with a list of its own: THIRD-PARTY.md and the folder “licenses” in it.'));
const size = (p) => (fs.statSync(p).isDirectory() ? files(p).reduce((n, f) => n + fs.statSync(path.join(p, f)).size, 0) : fs.statSync(p).size), kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1000) + ' KB');
console.log(`${NAME} ${VERSION} on Wasm Spindle ${pinned.version}: extension ${kb(size(path.join(out, 'extension')))} (ours ${kb(['canvas.js', 'canvas.css', 'keeper.js', 'space-first.js', 'space-after.js'].reduce((n, f) => n + size(path.join(out, 'extension', f)), 0))}), web ${kb(size(path.join(out, 'web')))}, home.mjs ${kb(size(path.join(out, 'home.mjs')))}`);
