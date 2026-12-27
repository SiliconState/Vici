// Builds everything into dist/: the extension, the canvas for any browser, and the one-file program for a machine that stays on.
//   node build.mjs          build
//   node build.mjs --desktop   also make downloads from the Node 22.22.1 releases unpacked in dist/node
//   node build.mjs --tiny   also build the small machine (tiny/), which needs Rust
//   node build.mjs --tiny=all   and for every kind of Linux device, each as one file that needs nothing else
//   node build.mjs --pin    take a new Wasm Spindle from its own repository (SPINDLE=path) and write down exactly what it is
import { gzipSync } from 'node:zlib';
import { files } from './inventory.mjs';
import esbuild from 'esbuild'; import { parser } from '@lezer/javascript'; import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createHash } from 'node:crypto'; import { fileURLToPath } from 'node:url';
import { CARRY_CSP, FRAME_CSP, FRAME_HEADERS, HOST_FILE, PAGE_CSP, WEB_CSP, vercelFile } from './src/extension/sealed.mjs'; import { manifestFrom } from './src/extension/manifest.mjs'; import { GET, HOUSE, NAME, SITE, SOURCE, VERSION } from './src/name.mjs'; import { DOWNLOADS, RELEASE, SEALED, at as fileAt } from './src/web/downloads.mjs'; import { FONTS, facesOf } from './src/canvas/fonts.mjs'; import { inNode, inPage, inProgram, inTiny, licenses } from './licenses.mjs'; import { nodeLicense, version as nodeVersion } from './desktop/node.mjs'; import { dressOf, varsOf } from './src/canvas/theme.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), at = (...p) => path.join(here, ...p), out = at(process.env.OUT ?? 'dist'), vendor = at('vendor/wasm-spindle'), lock = at('vendor/wasm-spindle.lock.json');
const hash = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');

if (process.argv.includes('--pin')) {
  const from = process.env.SPINDLE ?? path.join(os.homedir(), 'Projects/SiliconState/Wasm/wasm-linux/out/browser-install'); fs.rmSync(vendor, { recursive: true, force: true }); fs.cpSync(from, vendor, { recursive: true });
  fs.writeFileSync(lock, JSON.stringify({ version: JSON.parse(fs.readFileSync(path.join(vendor, 'manifest.json'))).version, files: Object.fromEntries(files(vendor).map((f) => [f, hash(path.join(vendor, f))])) }, null, 1) + '\n');
}
if (!fs.existsSync(lock)) throw Error('There is no Wasm Spindle here yet: run  node build.mjs --pin');
const pinned = JSON.parse(fs.readFileSync(lock)), wrong = files(vendor).filter((f) => pinned.files[f] !== hash(path.join(vendor, f))), gone = Object.keys(pinned.files).filter((f) => !fs.existsSync(path.join(vendor, f))); if (wrong.length || gone.length) throw Error(`Wasm Spindle is not the one written down: ${[...wrong, ...gone].slice(0, 5).join(', ')}`);

// --- what goes where
const small = { bundle: true, minify: !process.argv.includes('--plain'), target: 'es2022', charset: 'utf8', legalComments: 'none', loader: { '.html': 'text', '.csv': 'text' }, logLevel: 'warning' };
/** Lines are long here, so a comment put into the middle of one takes what follows out of the program without a word. That has happened four times, once to a check, which then found everything in order. */
const SWALLOWS = /[)}\]];(?:\s|$)|\s\/\/ |\b(?:(?:const|let) [\w$[{].*?=|(?:if|for|while) \(|return [\w$!([{]).*[;})]\s*$/, sources = (dir) => fs.readdirSync(at(dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(`${dir}/${e.name}`) : /\.m?js$/.test(e.name) ? [`${dir}/${e.name}`] : []));
const hidden = ['src', 'desktop', 'test'].flatMap(sources).flatMap((f) => { const t = fs.readFileSync(at(f), 'utf8'), bad = []; parser.parse(t).iterate({ enter: ({ name, from, to }) => { if (name === 'LineComment' && t.slice(t.lastIndexOf('\n', from) + 1, from).trim() && SWALLOWS.test(t.slice(from + 2, to))) bad.push(`${f}:${t.slice(0, from).split('\n').length}`); } }); return bad; });
if (hidden.length) { console.error(`Not built: a comment hides code at ${hidden.join(', ')}.`); process.exit(1); }
/** What the bundler only warns of, such as one name given twice, is a mistake here. */
const bundle = async (o) => { const done = await esbuild.build(o); if (done.warnings.length) { console.error('Not built: see the warnings above.'); process.exit(1); } return done; };
/** The typeface, written into the page of a sealed tool: it can fetch nothing, not even that. Its first words are not left to the bundler, which drops them: only where the strict rules hold can the code of a tool not climb up
 * to whoever called it, and take hold of the functions that speak to the canvas. */
const inFrames = facesOf((f) => 'data:font/woff2;base64,' + fs.readFileSync(at('src/canvas/fonts', f)).toString('base64'));
const runtime = (await bundle({ ...small, entryPoints: [at('src/canvas/runtime.js')], write: false, format: 'iife', banner: { js: '"use strict";' }, plugins: [{ name: 'faces', setup(b) { b.onResolve({ filter: /^font-faces$/ }, (a) => ({ path: a.path, namespace: 'faces' })); b.onLoad({ filter: /.*/, namespace: 'faces' }, () => ({ contents: inFrames, loader: 'text' })); } }] })).outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script');
const frame = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${FRAME_CSP}"><script>${runtime}</script>`; // the machine that serves it adds the rest of the seal as headers; if one did not, this much holds anyway
const power = (await bundle({ ...small, entryPoints: [at('src/home/power-page.js')], write: false, format: 'esm' })).outputFiles[0].text.trim().replace(/<\/script/gi, '<\\/script'); // the page a machine works in for others
const frameUrl = 'frame.html?' + createHash('sha256').update(frame + JSON.stringify(FRAME_HEADERS)).digest('hex').slice(0, 12); // named after what is in it, so a browser may keep it for good
const given = (webFiles = []) => ({ name: 'given', setup(b) {
  b.onResolve({ filter: /^spindle\// }, (a) => ({ path: './' + a.path.slice(8), external: true })); // Wasm Spindle's own files stay files of their own
  b.onResolve({ filter: /^demo\// }, (a) => ({ path: './' + a.path, external: true })); // and so does what only the front page on the web needs
  b.onResolve({ filter: /^(runtime-text|web-files|frame-url|kept-files|power-text|frame-text)$/ }, (a) => ({ path: a.path, namespace: 'given' })); b.onLoad({ filter: /.*/, namespace: 'given' }, (a) => ({ 'runtime-text': { contents: runtime, loader: 'text' }, 'power-text': { contents: power, loader: 'text' }, 'frame-text': { contents: frame, loader: 'text' }, 'frame-url': { contents: frameUrl, loader: 'text' }, 'kept-files': { contents: JSON.stringify(webFiles), loader: 'json' }, 'web-files': { contents: JSON.stringify(webFiles), loader: 'json' } })[a.path]);
} });
const fresh = (dir) => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); return dir; }, page = fs.readFileSync(at('src/canvas/page.html'), 'utf8').replaceAll('%NAME%', NAME).replaceAll('%HOUSE%', HOUSE.name), put = (dir, name, text) => fs.writeFileSync(path.join(dir, name), text);
/** What every page needs before it runs: the styles with the colours of day and night, the typeface, and the few lines that settle which of the two it is. */
const common = async (dir) => { const css = `${facesOf((f) => 'fonts/' + f)}:root{${varsOf(null, false)}}:root[data-look=dark]{${varsOf(null, true)}}${fs.readFileSync(at('src/canvas/canvas.css'), 'utf8')}`; put(dir, 'canvas.css', esbuild.transformSync(css, { loader: 'css', minify: true }).code); await bundle({ ...small, entryPoints: { look: at('src/canvas/look-first.mjs'), samples: at('src/canvas/samples.js') }, outdir: dir, format: 'iife' });
  fs.mkdirSync(path.join(dir, 'fonts'), { recursive: true }); for (const f of [...FONTS.map((x) => x[1]), 'OFL.txt']) fs.copyFileSync(at('src/canvas/fonts', f), path.join(dir, 'fonts', f)); fs.mkdirSync(path.join(dir, 'icons'), { recursive: true }); for (const f of fs.readdirSync(at('src/extension/icons'))) fs.copyFileSync(at('src/extension/icons', f), path.join(dir, 'icons', f)); };

/** What a chat or a search shows of the page. The picture and the address have to be whole addresses, so they are there once it is written down where the page stands. */
const aboutOf = (title, text, url, up = '') => [`<meta name="description" content="${text}">`, ...Object.entries({ 'og:type': 'website', 'og:site_name': NAME, 'og:title': title, 'og:description': text, ...(SITE && { 'og:url': url, 'og:image': SITE + '/card.jpg', 'og:image:width': 1200, 'og:image:height': 630, 'og:image:alt': 'A canvas with a board, a drawing and a vote on it' }) }).map(([k, v]) => `<meta property="${k}" content="${v}">`), '<meta name="twitter:card" content="summary_large_image">', `<link rel="apple-touch-icon" href="${up}icons/touch.png">`].join('\n'), about = aboutOf(`${NAME}: a canvas that becomes what you need`, 'Say what you want and it appears. It lives on your computer, and on those of the people you invite.', SITE + '/');
const DESK = dressOf(null, false).desk;
/** What stands in every page on the web, before all else. */
const again = `<script>${esbuild.transformSync(fs.readFileSync(at('src/web/again.js'), 'utf8'), { minify: true }).code.trim()}</script>`, mark = `'sha256-${createHash('sha256').update(again.slice(8, -9)).digest('base64')}'`; if (!PAGE_CSP.includes(mark)) throw Error(`src/web/again.js has changed. Its mark in src/extension/sealed.mjs and in tiny/src/http.rs has to be ${mark}`);
// Compress static text once, not each time the desktop serves a page. The
// browser still sees the same files as dist/web, including the frame and CSP.
function embedded(name, type, bytes) {
  const gzip = type.startsWith('text/') && bytes.length >= 512;
  return [name, type, (gzip ? gzipSync(bytes) : bytes).toString('base64'), gzip];
}
async function web() {
  const webTest = process.env.WEB_TEST === '1', previous = process.env.PREVIOUS_WEB;
  if (previous && fs.existsSync(path.join(out, 'web')) && fs.realpathSync(path.join(previous, 'web')) === fs.realpathSync(path.join(out, 'web')))
    throw Error('Keep the previous web build in a separate directory.');
  const dir = fresh(path.join(out, 'web')); await bundle({ ...small, define: { WEB_TEST: String(webTest) }, entryPoints: { canvas: at('src/web/main.mjs') }, outdir: dir, format: 'esm', splitting: true, chunkNames: 'part-[hash]', plugins: [given()] }); await common(dir); put(dir, 'index.html', page.replace('<title>', `${about}\n<title>`).replace('</title>', () => `</title>\n${again}`).replace('<meta name="viewport"', `<meta http-equiv="Content-Security-Policy" content="${WEB_CSP.replace(" frame-ancestors 'none';", '')}">\n<meta name="viewport"`).replace('<link rel="icon"', '<link rel="manifest" href="app.webmanifest">\n<link rel="icon"')); for (const f of ['icon.svg', 'touch.png']) fs.copyFileSync(at('src/web', f), path.join(dir, 'icons', f)); // so a browser can install it as an app
  put(dir, 'app.webmanifest', JSON.stringify({ name: NAME, short_name: NAME, start_url: './', display: 'standalone', background_color: DESK, theme_color: DESK, icons: [{ src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' }, { src: 'icons/icon-128.png', sizes: '128x128', type: 'image/png' }] }));
  const pageNotices = ['In the page', inPage()];
  put(dir, 'licenses.txt', licenses([pageNotices], '', webTest)); put(dir, 'frame.html', frame); const keep = files(dir).filter((f) => f === 'licenses.txt' || !f.endsWith('.txt')).map((f) => (f === 'index.html' ? './' : f === 'frame.html' ? frameUrl : f));
  await bundle({ ...small, entryPoints: { offline: at('src/web/offline.mjs') }, outdir: dir, format: 'iife', define: { STAMP: JSON.stringify(createHash('sha256').update(files(dir).map((f) => hash(path.join(dir, f))).join()).digest('hex').slice(0, 12)) }, plugins: [given(keep)] });
  const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' }, list = files(dir).map((f) => embedded(f, type[path.extname(f)], fs.readFileSync(path.join(dir, f))));
  const programFiles = (runtime) => {
    const notices = licenses([pageNotices, ['In the program', inProgram(runtime)]], '', webTest);
    return list.map((file) => file[0] === 'licenses.txt' ? embedded(file[0], file[1], Buffer.from(notices)) : file);
  };
  await bundle({ ...small, target: 'node22', platform: 'node', entryPoints: [at('src/home/home.mjs')], outfile: path.join(out, 'home.mjs'), format: 'esm', plugins: [given(programFiles())] }); fs.chmodSync(path.join(out, 'home.mjs'), 0o755);
  put(dir, 'carry.html', fs.readFileSync(at('src/web/carry.html'), 'utf8').replace('%CSP%', CARRY_CSP).replace('%NAME%', NAME).replace(/%(DAY|NIGHT)(INK)?%/g, (_, when, ink) => dressOf(null, when === 'NIGHT')[ink ? 'soft' : 'desk'])); await bundle({ ...small, entryPoints: { carry: at('src/web/carry.mjs') }, outdir: dir, format: 'esm' });
  await tour(dir); put(dir, '_headers', HOST_FILE); put(dir, 'vercel.json', vercelFile(SITE)); fs.copyFileSync(at('src/web/card.jpg'), path.join(dir, 'card.jpg')); await downloads(path.join(dir, 'get')); // for whoever puts this folder on the web
  // A tab running yesterday's build may still request a lazy import. Keep
  // those URLs and any previous source offer out of the new offline cache,
  // desktop programs and downloads, but inside the checked web inventory.
  if (previous) {
    const inventory = JSON.parse(fs.readFileSync(path.join(previous, 'web-files.json'), 'utf8'));
    for (const [name, digest] of Object.entries(inventory)) {
      if (!/^(?:part-[A-Z0-9]+\.js|vici-source-[a-f0-9]+\.zip)$/.test(name)) continue;
      const from = path.join(previous, 'web', name), to = path.join(dir, name);
      if (!fs.lstatSync(from).isFile() || hash(from) !== digest) throw Error(`Changed in the previous build: ${name}`);
      if (!fs.existsSync(to)) fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
      else if (hash(to) !== digest) throw Error(`Two builds disagree about ${name}`);
    }
  }
  // Keep the inventory outside the web root. Publication checks the staged copy
  // against these exact bytes, including the host configuration.
  put(out, 'web-files.json', JSON.stringify(Object.fromEntries(files(dir).filter((f) => f !== '_headers').map((f) => [f, hash(path.join(dir, f))])), null, 2));
  if (process.argv.includes('--desktop')) await (await import('./desktop/build.mjs')).desktop(out, { ...small, plugins: [given(programFiles(await node()))] });
}
/** What only somebody new to it on the web needs: the page under the first screen, and the frame its demos run in. No canvas waits for it, no machine at home serves it, and nothing of it is kept for later. */
async function tour(dir) {
  const to = path.join(dir, 'demo'); await bundle({ ...small, entryPoints: { tour: at('src/web/tour/tour.mjs'), show: at('src/web/tour/show.mjs') }, outdir: to, format: 'esm', splitting: true, chunkNames: 'part-[hash]' });
  put(to, 'tour.css', esbuild.transformSync(fs.readFileSync(at('src/web/tour/tour.css'), 'utf8'), { loader: 'css', minify: true, target: ['chrome111', 'firefox113', 'safari16.4'] }).code); put(dir, 'show.html', fs.readFileSync(at('src/web/tour/show.html'), 'utf8').replace('%CSP%', PAGE_CSP.replace(" frame-ancestors 'none';", '')).replace('%NAME%', NAME));
  // The same page at an address of its own, for whoever has a canvas already and would otherwise never see it. Its files are named from the top, because it is opened as /tour as well as /tour/.
  put(fresh(path.join(dir, 'tour')), 'index.html', fs.readFileSync(path.join(dir, 'index.html'), 'utf8').replace('<html lang="en">', '<html lang="en" id="tour">').replace(/ (src|href)="(?!https?:|\/|#)/g, ' $1="/').replace(`content="${SITE}/"`, `content="${SITE}/tour"`).replace(`<title>${NAME}</title>`, `<title>${NAME} at work</title>`));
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
  put(dir, 'space-worker.js', "import './space-first.js';\nimport './background.js';\nimport './space-after.js';\n"); put(dir, 'canvas.html', page.replace('<meta name="viewport"', `<meta http-equiv="Content-Security-Policy" content="${PAGE_CSP.replace(" frame-ancestors 'none';", '')}">\n<meta name="viewport"`)); /* the pages of Spindle keep their own rules */ put(dir, 'frame.html', '<!doctype html><title>Sealed</title>\n');
  put(dir, 'engine.html', `<!doctype html>\n<meta charset="utf-8">\n<title>${NAME}</title>\n<script type="module" src="engine.mjs"></script>\n<script type="module" src="keeper.js"></script>\n`);
  put(dir, 'licenses.txt', licenses([['In the canvas', inPage()]], 'Wasm Spindle, which is in this extension too, has a list of its own: THIRD-PARTY.md and the folder “licenses”.'));
  put(dir, 'manifest.json', JSON.stringify(manifestFrom(JSON.parse(fs.readFileSync(path.join(vendor, 'manifest.json'))), { name: NAME, version: VERSION }), null, 2) + '\n');
}
fs.mkdirSync(out, { recursive: true }); await Promise.all([web(), extension()]);
const TINY = [['x64', 'x86_64-unknown-linux-musl'], ['arm64', 'aarch64-unknown-linux-musl'], ['armv7', 'armv7-unknown-linux-musleabihf']];
if (process.argv.some((x) => /^--tiny(=all)?$/.test(x))) {
  // The compiler writes into its messages where every source file was. On whose computer that is does not belong in what is handed out.
  const cargo = (more = [], flags = []) => execFileSync('cargo', ['build', '--release', '--quiet', ...more], { cwd: at('tiny'), stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: [`--remap-path-prefix=${os.homedir()}=~`, ...flags].join('\x1f') } }); cargo(); fs.copyFileSync(at('tiny/target/release/holder'), path.join(out, 'holder'));
  if (process.argv.includes('--tiny=all')) for (const [name, target] of TINY) { // Rust's own linker does for all of them: no other compiler is needed
    try { cargo(['--target', target], ['-Clinker=rust-lld', '-Ctarget-feature=+crt-static']); } catch { throw Error(`Could not build for ${name}. Is it there? rustup target add ${target}`); }
    fs.copyFileSync(at(`tiny/target/${target}/release/holder`), path.join(out, 'holder-linux-' + name));
  }
}
/** With everything that can be handed out, the list for all of it. */
if (process.argv.includes('--desktop') && process.argv.includes('--tiny=all')) put(out, 'licenses.txt', licenses([['In the page, the programs and the extension', inPage()], ['In the desktop programs', inProgram(await node())], ['In the sealed machine', inTiny(TINY.map(([, target]) => target))]], 'The extension also has Wasm Spindle inside, with a list of its own: THIRD-PARTY.md and the folder “licenses” in it.'));
const size = (p) => (fs.statSync(p).isDirectory() ? files(p).reduce((n, f) => n + fs.statSync(path.join(p, f)).size, 0) : fs.statSync(p).size), kb = (n) => (n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.round(n / 1000) + ' KB');
console.log(`${NAME} ${VERSION} on Wasm Spindle ${pinned.version}: extension ${kb(size(path.join(out, 'extension')))} (ours ${kb(['canvas.js', 'canvas.css', 'keeper.js', 'space-first.js', 'space-after.js'].reduce((n, f) => n + size(path.join(out, 'extension', f)), 0))}), web ${kb(size(path.join(out, 'web')))}, home.mjs ${kb(size(path.join(out, 'home.mjs')))}`);
