# Developing Vici

- [Build it](#build-it)
- [Test it](#test-it)
- [Find your way](#find-your-way)
- [A copy of your own on the web](#a-copy-of-your-own-on-the-web)
- [Publishing vici.stackhaus.xyz](#publishing-vicistackhausxyz)
- [What is inside](#what-is-inside)

## Build it

You need [Node](https://nodejs.org) 22 or later. Tools that run in a browser need Chrome, Edge or Chromium for the tests.

```sh
git clone https://github.com/SiliconState/Vici
cd Vici/app
npm install
node build.mjs            # about a second
node dist/home.mjs --window
```

The last line starts the desktop program from source, with your canvases in `~/.vici`. Everything ends up in `dist/`:

| Folder or file | What it is |
| :--- | :--- |
| `dist/web/` | the page for any browser: plain files, nothing to run on the server |
| `dist/extension/` | the Chrome extension, to load as it is |
| `dist/home.mjs` | the desktop program, as one file for Node |

| Option | Makes |
| :--- | :--- |
| `--desktop` | the downloads for Windows, Mac and Linux in `dist/desktop/`. The first time it fetches the official Node programs, and takes only the exact files that `desktop/node.mjs` names |
| `--tiny` | the sealed machine for this computer. It needs [Rust](https://rustup.rs) |
| `--tiny=all` | the sealed machine for x64, ARM and older Raspberry Pis |

There is no framework and no bundler configuration to learn. [esbuild](https://esbuild.github.io) puts the files together, and `build.mjs` says how.

## Test it

```sh
npm run typecheck          # check the annotated JavaScript without building
node test/all.mjs          # everything, about five minutes; needs Chrome
node test/all.mjs quick    # what needs no browser
node test/canvas.mjs ice   # one part of one suite
node test/landscape.mjs    # offline tool files, intake and phone handoff
node test/steer.mjs        # concurrent Make requests and late replies
node test/sources.mjs      # failed web reads and local choices, with a stand-in site
```

The desktop recovery and history modules use `// @ts-check` and share types in `app/types/`. Add that comment to opt another file in. The checker writes nothing and never runs in Vici. Keep validating what arrives from disk, the network and tools.

More than 1,000 checks run the real thing: several people in real browsers, machines that are killed in the middle of a change, simulated home routers, hostile tools that try to get out. A bug that is fixed gets a check that fails without the fix.

- `SHOTS=folder` keeps pictures of what the browsers showed.
- `node test/hunt.mjs 60` makes up random stories for a minute, of people who write, leave and come back, and reports any that ends differently for two of them.
- `node test/live.mjs` tries the real web address over the internet, so it is not part of the others.
- `node test/pictures.mjs` takes the pictures in these guides anew, and with `demos` only those of the front page.
- Checks for the sealed machine and the downloads are left out if those have not been built.
- On Windows, run one suite at a time. `nat`, `site` and `public` need Linux.

### Compare two builds

From `app/`, run `node test/measure.mjs /path/to/other/app --browser` with both revisions already built from their own lockfiles. Omit `--browser` to skip Chrome. Use only a trusted comparison tree: the test runs its code. It does not need real accounts.

The warmup restores a file and checks desktop plan status across revisions in both directions. The test then alternates seven runs per build, reporting medians. Both revisions open the same saved history, type 100 edits and transfer the **same** file (the other build’s `dist/home.mjs`) over local WebSockets. The holder restarts before a fresh member joins and verifies every byte. `disk` counts the history and stored file parts, `bytes` counts WebSocket payloads, not headers or framing.

Each Chrome visit uses a fresh profile. `first` and `reload` time the page through the starter tools settling, from navigation. `firstHTTP` and `reloadHTTP` count HTTP response bytes at the desktop, including headers and the initial offline install. `scriptsGzip` estimates the compressed size of unique scripts loaded by the page through desktop status, not the entire offline cache. Do not treat small differences in local timings as guarantees for other devices or networks.

## Find your way

Everything is in `app/`.

| Folder | What is in it |
| :--- | :--- |
| `src/core/` | The signed history, keys, roles, links, files, shared text, jobs, shared work and connections. It needs no screen and no browser |
| `src/canvas/` | The canvas: sealed frames, making and mending tools, the chat, the panel, the code window, the looks. `guide.mjs` is what a model reads about writing a tool |
| `src/pieces/` | The first tools: bar, board, people, pointers, background, and the ready-made ones |
| `src/models/` | Finding models, choosing one, lending them to others |
| `src/home/` | The desktop program: serving, lending, agents, its share of heavy work, installing itself |
| `src/web/`, `src/extension/` | What only the page or only the extension needs |
| `src/web/tour/` | The canvases at work on the front page. Each is written down in `plays/`: who is there, what they say, and what they do then. The tools they use are in `tools/` |
| `desktop/` | Making the one-file programs out of the official Node |
| `tiny/` | The sealed machine, in Rust. [More about it](../app/tiny/README.md) |
| `test/` | The checks. Each suite is a program of its own |
| `vendor/` | Wasm Spindle 0.2.0, copied from its release and never changed here |

**Good places to begin:** `src/core/history.mjs` for how changes are signed and agreed on, `src/canvas/frame.mjs` for how a tool is sealed, `src/canvas/make.mjs` for how words become a tool, and `src/canvas/runtime.js` for what a tool finds inside its frame.

**Names and addresses** are set in one place, `src/name.mjs`.

**When you change a ready-made tool,** run `node test/former.mjs --write`. Canvases keep a copy of the tools in them, and this list is how an old copy is recognised and shown as it is today.

## A copy of your own on the web

`dist/web` is a folder of plain files, so any host with HTTPS will do. Whoever controls the address controls the program that people get there, and that can be you:

```sh
node dist/home.mjs --site https://canvas.example.com     # links from this program lead there
node dist/home.mjs --site none                           # or people paste them into their own Vici
```

A host that reads `vercel.json` or `_headers` is best, such as Vercel, Cloudflare Pages or Netlify. With those, Chrome itself keeps the tools sealed, and they start even when the host cannot be reached. On others, such as GitHub Pages, tools are sealed by the page alone, and those that other people wrote ask before they start.

A canvas is kept for one web address. When yours moves, write the new one as `SITE` into `src/name.mjs` and put the old one into `FORMER`, and let both serve the same files. Whoever comes by the old address is then led to the new one, and their canvases, files and models come along by themselves (`src/web/moved.mjs`).

## Publishing vici.stackhaus.xyz

```sh
node build.mjs --tiny=all --desktop && node test/all.mjs
node publish.mjs         # looks for anything personal in it, and says what differs from what is online
node publish.mjs --go    # puts it there, then compares every file and every header
node test/live.mjs       # tries it there as strangers would
```

For a web test between releases, set `WEB_TEST=1` for the build and tests. The canvas and notices will distinguish the test from the release linked on the downloads page. Do not distribute the programs built for this check. For continuity, set `PREVIOUS_WEB` to the absolute path of the previous trusted build’s `dist` directory. Check that build against the live site first. The new site keeps the inventoried `part-*.js` files for open tabs and `vici-source-*.zip` files for earlier source offers. It does not add those extra files to the offline installation.

`publish.mjs` checks the staged site against `dist/web-files.json` before contacting the host. Rebuild and retest if a file changed. The inventory guards against accidental edits and extra files; it is not signed and does not protect against a compromised builder.

The page at `/get` leads to the newest release on GitHub. It expects the files in `dist/desktop/`, the three `dist/holder-linux-*`, `vici-extension.zip`, `licenses.txt` and `SHA256SUMS.txt`, under exactly these names. `node release.mjs` gathers them, and refuses any that says on whose computer it was built.

### Release checks for maintainers

- Review the exact release commit, including the dependency locks and static headers. Run `node build.mjs --desktop` and `node test/desktop.mjs`. The latter checks the actual Windows executable and runs the Linux installer in a temporary home on Linux. On Windows also test install, startup, upgrade and uninstall as a standard user. Test the optional relay with `node test/relay.mjs` and coturn on PATH, or set `TURNSERVER` to its full path to include it in `node test/all.mjs`.
- For official releases, publish the matching source and build instructions at the release tag `vX.Y.Z` before distributing the app. Keep `SOURCE` and `VERSION` accurate. Include the [Apache License, Version 2.0](../LICENSE) and preserve third-party notices. A static host is trusted to deliver the code: restrict deploy access, require review and MFA, and check the deployed files and headers. The comparison is not a signature or proof that every visitor receives the same code.
- **Windows:** the release owner must verify publisher identity and obtain a trusted code-signing service or certificate. Sign and timestamp the final executable after packaging and testing, verify with `signtool verify /pa /v`, then generate the release checksums. Keep signing keys out of the build tree. Signing does not guarantee SmartScreen reputation. WinGet or Store listing is a separate publisher submission.
- **Linux:** sign the final checksum list with the release owner's signing key, publish the detached signature and distribute its fingerprint independently. If packaging for a distro, follow its maintainer and signing process. Neither local menu registration nor a SHA-256 checksum registers the publisher.

**The front page** stands under the first screen for whoever has no canvas yet, and at `/tour` for everybody. A link such as `/tour#race` leads to one of its canvases. To add one, write it down like the others in `src/web/tour/plays/` and name it in `plays.mjs`. `test/tour.mjs` then plays it through as well, and compares it with the same one opened at its end.

**Links into a canvas from another site.** `?theme=light` or `dark` sets the look, `#tool=board` brings a ready-made tool, and `#make=…` a wish in the visitor's own words. The tool or the wish waits until they press the button, and nothing after the `#` reaches a server. The names of the tools are in `src/canvas/ready.mjs`.

## What is inside

| | Used for | Licence |
| :--- | :--- | :--- |
| [Wasm Spindle](https://github.com/SiliconState/WASM_Spindle) | Sign-in code in the desktop and home programs; Linux and the models' keys in the Chrome extension | [MIT](../app/vendor/wasm-spindle/licenses/Spindle.txt) for the sign-in code. The extension includes [other components](../app/vendor/wasm-spindle/THIRD-PARTY.md) under their own terms. |
| [CodeMirror](https://codemirror.net) | the code window | MIT |
| [noble](https://paulmillr.com/noble/) | cryptography where the browser offers none | MIT |
| [Geist](https://vercel.com/font) | the typeface | SIL Open Font License |
| [Node](https://nodejs.org) | the desktop programs | MIT and others |
| [dalek](https://github.com/dalek-cryptography/curve25519-dalek), [mio](https://github.com/tokio-rs/mio), [serde](https://serde.rs) and what they bring | the sealed machine | BSD, MIT and Apache |

The full texts travel with every copy, as `licenses.txt`.
