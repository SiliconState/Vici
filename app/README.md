# Vicus 0.0.1

A shared canvas that becomes the tools you ask for, on the computers of the people using it. The name is set in one place, `src/name.mjs`. Burgus was the code name, and the project at Vercel still has it. The plan is in `../CHARTER.md`.

## Open it

**In any browser, with nothing to install.** Open https://vicus.stackhaus.xyz. The canvas is kept in that browser. To make tools it needs a model: the bar offers one when you ask for something, by signing in at OpenRouter, which has free ones, with a key of your own, or from a model that runs on your computer. ChatGPT needs the program or the extension, see “Use your ChatGPT plan” below.

**On this computer.** You need Node 22 or later, and Chrome, Edge or Chromium.

    npm install                                       # once, if there is no node_modules folder
    node build.mjs                                    # half a second
    node dist/home.mjs --window --model dext:local    # holds your canvases, and lends the model that Dext calls "local"

It opens in a window of its own, and any browser on this computer can use http://localhost:4747. Without `--model` it uses Ollama, LM Studio, llama.cpp, vLLM or Jan if one is running. A model of 35 billion parameters makes a tool in about ten seconds here. One of 0.6 billion took four minutes and made nothing useful, so the smallest are used last. `node dist/home.mjs --help` lists the rest.

**As one file that needs nothing installed.** `node build.mjs --desktop` makes them in `dist/desktop/`. The first time it fetches the official Node programs from nodejs.org, and takes only the exact files that `desktop/node.mjs` names.

| System | File |
| :--- | :--- |
| Windows | `vicus-windows-x64.exe` |
| Mac | `vicus-macos-arm64.zip` (M1 and later), `vicus-macos-x64.zip` (Intel) |
| Linux | `vicus-linux-x64`, `vicus-linux-arm64` |

Without options it opens a window. `install` puts it in the menu and starts it when you sign in. `status` and `stop` do what they say, and `uninstall` removes the program but keeps your canvases. The Windows and Mac files have no certificate yet, so both systems warn about them, and a company's rules may block them. The Mac files have not been run on a Mac.

**In Chrome, as an extension.** Open `chrome://extensions`, switch on Developer mode, choose "Load unpacked", and pick `dist/extension`. It has Wasm Spindle 0.2.0 inside, so tools can also run Linux, and it uses Wasm Spindle's own keys and sign-ins.

## Use it

- **Make a tool:** type what you want into the bar. To change a tool, click it and say what should be different. Without a click, the model works out from your words which one you mean. If there is no model yet, your words wait in the bar and are carried out as soon as you have chosen one, also when signing in takes you to another page and back. If nothing comes of it, the bar says why and your words stand in it again. Press the name of the canvas at the top left for ready-made ones, the model, and everything else: this read-me calls that the panel.
- **Only for you:** tick “Only for me” and you get your own version of a tool, while everyone else keeps theirs. The others are not shown what you asked for. To share it later, press “Yours” on the tool.
- **Let someone in:** click Invite at the top right and send the link. It can let them change everything, use the tools, or only look, and there is one for another device of yours. The same place ends a link, takes someone out, or makes them an admin. Until a link is ended, whoever has it can come in. If two people have the same name, the second one is shown with a number.
- **Use your ChatGPT plan:** press the name at the top left, and under Model “Continue with ChatGPT”. That works in the program's window and in the extension. OpenAI gives such sign-ins to programs on people's own computers and not to web pages. On a page from the web you therefore add the program on your computer as a machine first, with the line it prints, and then ChatGPT answers on that page too. It answers you alone, whatever you lend to others. An agent works with it only if you choose it for that agent, and then takes jobs from nobody but you. What was used, and a limit for it, are in ChatGPT's settings. Before Vicus is sold or offered as a hosted service with this in it, OpenAI wants to be asked: [their form](https://openai.com/form/sign-in-with-chatgpt-interest/).
- **Give a job to an agent:** add one in the panel, on a machine that lends a model, then type `@`, its name and the job into the bar. It carries on when every laptop is closed. It asks you before it reaches any website.
- **Use somebody's model:** if you have none, the bar offers to ask whoever has one. They agree with one press.
- **Work with somebody in another home:** copy the link with the box "It works in other places too" ticked. Send the message it copies. The link in it opens in any browser, and can be pasted into their own Vicus too. You find each other through public servers, the ones BitTorrent uses, and then your computers talk directly. Those servers see your network addresses and a number that means nothing to them, and nothing of the canvas. You can switch it off again under "This canvas".
- **When that is not enough:** some office and phone networks allow no direct line. Then it takes one machine that both of you can reach, such as a small cloud server or a PC behind a tunnel, started with `--url` and that address, or a third person whom you can both reach. Vicus passes things on by itself, and tells you when nobody can.
- **Files:** drop them on the canvas, up to 2 GB each. Tools can read them, and run a WebAssembly engine that lies there as a `.wasm` file, sealed off like everything else.
- **Keep a copy:** “Save a copy” in the panel writes a file with the whole canvas and the key to it, and “Load a copy” opens it in any browser. One that a guest saved can only be looked at.
- **On a phone:** the tools stand one under another, and a swipe scrolls through them. Hold a card on the board for a moment to drag it.
- **From the keyboard:** `Ctrl+K` goes to the bar, `Ctrl+Z` takes back your last change, and `Escape` closes what was opened last. Holding `Escape` opens the panel. The name at the top left does so too, and no tool can cover it.
- **The panel:** drag it by its top to wherever you want it, and pull any edge or corner to size it. Where it is wide it shows two columns, and the button beside the × does that at once. Taken away from its place it stays open while you work, and is there again next time. Brought back under the name, it is a menu that closes by itself.
- **Light or dark:** it follows your device. Under Look in the panel you can fix it to one of the two, for this browser only.
- **Heavy work:** a tool with a lot to work out shares it among your own devices. Someone else's computer joins in after they say yes. Two ready-made tools show it: "Deep zoom", and "Studio", where you build a 3D scene together and every computer helps to photograph it.

## A link that opens in any browser

Links lead to the web version at https://vicus.stackhaus.xyz. It is `dist/web`: a folder of plain files, about 800 KB, with nothing to run on the server.

The host sees that somebody opens the page, and never which canvas or what is in it: that part of a link stays in the browser. But whoever controls the address controls the program that people get there, so it should be yours.

**To put a new build there:**

    node build.mjs && node test/all.mjs
    node publish.mjs         # looks for anything personal in it, and says what differs from what is online
    node publish.mjs --go    # puts it there through Vercel, then compares every file and every header
    node test/live.mjs       # tries it there as strangers would, over the internet

The address is `SITE` in `src/name.mjs`. `publish.mjs` touches one project at Vercel, `burgus`, and nothing else in the account. That stays so when the product gets another name.

It first stood at https://canvas.stackhaus.xyz (`FORMER` in `src/name.mjs`), and a browser keeps canvases for one address only. So the page goes on working there for whoever has a canvas there, says where it is now, and hands out links to the new address. Everybody else is sent on, with the link they came with.

**The way in from https://stackhaus.xyz.** The main site leads here, and what somebody chose there comes along: `?theme=light`, `dark` or `dim` is the look, `#tool=board` a ready-made tool, `#make=…` a wish in their own words. The tool or the wish waits until they press the button here, and nothing after the `#` reaches a server. "by Stackhaus" leads back. The addresses are `HOUSE` in `src/name.mjs`, and the tools are those in `src/canvas/ready.mjs`: "Deep zoom" is `#tool=deep-zoom`.

**To hand out a copy of your own instead,** put the folder on any web host with HTTPS and start the program with `--site https://your.address`, or with `--site none` for links that people paste into their own Vicus. A host that reads `vercel.json` or `_headers` (Vercel, Cloudflare Pages, Netlify) is best: with those, Chrome itself keeps tools sealed off, and tools start even when the host can't be reached. On others, such as GitHub Pages, tools are sealed by the page alone, and those that other people wrote ask before they start.

## A machine that stays on

Any computer will do: a PC at home, a cloud machine, a Raspberry Pi. Without one, a canvas can only be reached while somebody has it open.

| | Full machine | Sealed machine |
| :--- | :--- | :--- |
| Start it | `node dist/home.mjs`, or the one-file program with `--quiet` | `dist/holder-linux-arm64 --web web`, see `tiny/README.md` |
| Add it | Paste the line it prints under Machines | Type its address under Machines |
| What it can do | Read your canvas, lend models, run jobs, help with heavy work | Hold a copy and serve the page. It has no key |

    --url URL      an address it can be reached at from elsewhere
    --lend         lend its models and its share of heavy work to everyone in your canvases, not only to you (or decide it for each canvas, in the panel under Machines); never a ChatGPT plan
    --no-heavy     take no part in heavy work
    --no-models    lend no models
    --local        let nothing but this computer reach it, for a laptop on the road

It keeps everything in `~/.vicus`. For heavy work it needs Chrome, Edge or Chromium. Without one, it leaves that part out.

## Change it

| Folder | What is in it |
| :--- | :--- |
| `src/core/` | The signed history, keys, roles, links, files, shared text, jobs, sharing out work, connections. No screen, no browser needed |
| `src/canvas/` | The canvas: sealed frames, making and mending tools, the panel, the looks. `guide.mjs` is what a model reads about writing a tool, so read it before writing one by hand |
| `src/pieces/` | The first tools: bar, board, people, cursors, background, and the ready-made ones |
| `src/models/` | Finding models, choosing one, lending them to others |
| `src/home/` | The full machine: serving, lending, agents, its share of heavy work, installing itself |
| `src/extension/`, `src/web/` | What only the extension or the web page needs |
| `desktop/` | Making the one-file programs from the official Node 22.22.1, which it fetches and checks |
| `tiny/` | The sealed machine, in Rust. `node build.mjs --tiny` builds it for this computer, `--tiny=all` for the others |
| `vendor/` | Wasm Spindle 0.2.0, copied from its release and never changed here |

## Test it

    node test/all.mjs          # everything, about two minutes; needs Chrome
    node test/all.mjs quick    # without Chrome
    node test/canvas.mjs ice   # one part of one suite

`SHOTS=folder` saves screenshots. The checks for the Rust machine and the downloads are left out when those haven't been built. On Windows, `node test/NAME.mjs` runs one suite at a time; `nat`, `site` and `public` need Linux. `node test/live.mjs` tries the real web address over the internet, so it is never part of the others; `node test/picture.mjs` takes the preview picture anew. `node test/hunt.mjs 60` spends a minute on random stories of people writing, leaving and coming back, and reports any that ends differently for two of them.
