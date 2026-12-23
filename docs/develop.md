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
node test/all.mjs          # everything, about five minutes; needs Chrome
node test/all.mjs quick    # what needs no browser
node test/canvas.mjs ice   # one part of one suite
```

More than 1,000 checks run the real thing: several people in real browsers, machines that are killed in the middle of a change, simulated home routers, hostile tools that try to get out. A bug that is fixed gets a check that fails without the fix.

- `SHOTS=folder` keeps pictures of what the browsers showed.
- `node test/hunt.mjs 60` makes up random stories for a minute, of people who write, leave and come back, and reports any that ends differently for two of them.
- `node test/live.mjs` tries the real web address over the internet, so it is not part of the others.
- `node test/pictures.mjs` takes the pictures in these guides anew, and with `demos` only those of the front page.
- Checks for the sealed machine and the downloads are left out if those have not been built.
- On Windows, run one suite at a time. `nat`, `site` and `public` need Linux.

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

The page at `/get` leads to the newest release on GitHub. It expects the files in `dist/desktop/`, the three `dist/holder-linux-*`, `vici-extension.zip`, `licenses.txt` and `SHA256SUMS.txt`, under exactly these names. `node release.mjs` gathers them, and refuses any that says on whose computer it was built.

**The front page** stands under the first screen for whoever has no canvas yet, and at `/tour` for everybody. A link such as `/tour#race` leads to one of its canvases. To add one, write it down like the others in `src/web/tour/plays/` and name it in `plays.mjs`. `test/tour.mjs` then plays it through as well, and compares it with the same one opened at its end.

**Links into a canvas from another site.** `?theme=light` or `dark` sets the look, `#tool=board` brings a ready-made tool, and `#make=…` a wish in the visitor's own words. The tool or the wish waits until they press the button, and nothing after the `#` reaches a server. The names of the tools are in `src/canvas/ready.mjs`.

## What is inside

| | Used for | Licence |
| :--- | :--- | :--- |
| [Wasm Spindle](https://github.com/SiliconState/WASM_Spindle) | Linux and the models' keys in the Chrome extension | its own list is in [`THIRD-PARTY.md`](../app/vendor/wasm-spindle/THIRD-PARTY.md) |
| [CodeMirror](https://codemirror.net) | the code window | MIT |
| [noble](https://paulmillr.com/noble/) | cryptography where the browser offers none | MIT |
| [Geist](https://vercel.com/font) | the typeface | SIL Open Font License |
| [Node](https://nodejs.org) | the desktop programs | MIT and others |
| [dalek](https://github.com/dalek-cryptography/curve25519-dalek), [mio](https://github.com/tokio-rs/mio), [serde](https://serde.rs) and what they bring | the sealed machine | BSD, MIT and Apache |

The full texts travel with every copy, as `licenses.txt`.
