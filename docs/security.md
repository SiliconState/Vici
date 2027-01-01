# Security

A canvas is shared in full, including its history. People you invite and full machines you add can read it. A sealed storage machine does not receive the canvas key. Tools run in separate frames, but they share canvas data.

**No outside expert has checked the cryptography yet.** Until somebody has, keep what must never leak somewhere else.

- [Who can read what](#who-can-read-what)
- [Cryptography and compatibility](#cryptography-and-compatibility)
- [What a tool can do](#what-a-tool-can-do)
- [What agents and lent models can do](#what-agents-and-lent-models-can-do)
- [What nothing protects you from](#what-nothing-protects-you-from)
- [Found something?](#found-something)

## Who can read what

Every change to a canvas is signed by its author (Ed25519) and sealed with the key of the canvas (AES-256-GCM) before it leaves a computer. Every copy checks each change by itself, so nobody in between can alter one or make one up.

| | What they see |
| :--- | :--- |
| **People in the canvas** | Everything in it, and who changed what. A version of a tool that you made only for yourself stays on your device, but what is in the tool is shared |
| **Your full machines,** such as the desktop program | Everything in the canvases you gave them |
| **A sealed machine** | That a canvas exists, how much is written in it and when, and the network addresses that connect to it. Whoever comes shows it a new number each time, and not who they are. It does know the admins, as numbers without a name, because it lets nobody else change the lock or erase something. It cannot read what is written |
| **Whoever serves the web page** | The browser does not send the `#` part of the invite in its HTTP request. But the program the host serves can read it and the browser’s stored keys. Use a trusted HTTPS site, localhost or an independently verified build |
| **Meeting servers** | Network addresses, timing and an identifier they can use to correlate visits. Copying a link with **It works in other places too** enables discovery, usually through public WebTorrent trackers. Opening such a link also contacts them. STUN servers can see your network address |
| **An optional TURN relay** | Network addresses, relay account, timing and volume, not the contents of sealed changes. [Connection options](machines.md#reaching-it-from-elsewhere) are local to your browser |
| **A model provider** | What you ask, together with the tools and records it is about, the last few things said in the chat, and the names of the people in the canvas. With a model on your own computer, none of that leaves it |

**Links.** Anyone with an active invite can use it. Ending an invite does not remove people who already joined or erase the key from copies of the link. Treat links as secrets.

**Taking somebody out** changes the key of the canvas. They keep what they already had, and can open nothing that is written from then on. They can still notice that the canvas goes on: a machine that keeps it tells them that the lock was changed, and by which admin, and at the public servers they see that somebody is there.

**A saved copy** has a key of its own, which opens that one canvas. Under your name in the panel you see since when there are such copies, and can end them. **Copies saved before version 0.0.7** hold your own key for *all* your canvases: delete them, or keep them like a password, and save new ones.

**Erasing for good** removes something from the history itself, and from everything that a browser keeps so that a long canvas opens quickly. Every copy does it as soon as it hears of it. Somebody who has been offline since, or has kept a copy on purpose, still has it.

**On your own disk** the desktop program keeps the machine key in `home.json` and the desktop person's signing key and canvas links in `session.json`. These files, the browser profiles under `window/` (including the separate Windows profiles used from WSL) and any saved ChatGPT sign-in are sensitive. Vici does not encrypt the session file. Protect the whole data directory and its backups; do not share it to send a canvas.

The [desktop recovery](machines.md#recover-a-desktop-window) service is for the local owner page, not a remote login. The program checks the loopback connection, host, browser origin and request metadata, and the connecting account where available. This does not isolate people sharing a computer account or protect against local programs. Other profiles opening the same localhost desktop can recover the same identity. Use separate operating system accounts and data directories on shared computers.

### Cryptography and compatibility

Canvas history still uses Ed25519 signatures, SHA-256 hashes and AES-256-GCM encryption. Key distribution to individual members also uses elliptic-curve keys. Existing identities, invites, backups and sealed machines use these formats. **The canvas protocol is not post-quantum.**

With `--cert`, the desktop HTTPS server prefers hybrid X25519MLKEM768 key exchange in TLS 1.3 on supporting Node/OpenSSL builds. ML-KEM is standardized in [NIST FIPS 203](https://doi.org/10.6028/NIST.FIPS.203). Older clients can still negotiate conventional TLS. This applies only to that connection, not to signatures, stored data, plain HTTP, WebRTC, or TLS terminated by another server. Use HTTPS outside localhost: encryption of changes does not authenticate a web app delivered over HTTP.

When both ends support it, the browser uses a separate hybrid exchange for two things: returning the desktop pairing line to the web page and exchanging ChatGPT sign-in commands and status with your own desktop. Version 1 uses the `@noble/post-quantum` ML-KEM-768 + X25519 preset and AES-256-GCM. The pairing key is kept in the requesting browser for the round trip; a reply is accepted for up to 15 minutes. The plan exchange uses session keys and signed canvas messages. It does **not** change the encryption of model prompts, responses, shared records or files. Older clients without a version still use the earlier protocol. A failed version 1 exchange does not retry as legacy.

A protocol migration needs versioned key and message formats, authenticated capability negotiation, recovery and key rotation, and independent review. It must preserve historical verification, support the browser, desktop and Rust holder together, and measure storage, first sync and reconnect costs before rollout.

## What a tool can do

Other people write tools, and so do models. That is why every tool runs in a frame of its own that is sealed:

- Use the canvas permission card to allow a website once or for this tool. Reading and sending have separate permissions. Even a read sends the address, including any query. A site permission covers its origin, not the accuracy of a filter. You can pin exact GET addresses in [Examples](using.md#checking-a-change).
- **Desktop site access** needs its own decision. Previous browser approvals and auto-approval do not grant it; existing blocks still apply. The trusted local window checks the tool, version, destination and permission before dispatch and again before handing back the result. The desktop program accepts these requests only through the same owner checks as desktop recovery. It checks every resolved address, excludes private, special and directly connected networks, connects to a checked address, and never follows a redirect. It does not attach browser cookies or send the request through Stackhaus. The site sees your computer’s connection and whatever the tool sends. A public address is not proof that a site is trustworthy.
- [Alternate sources](using.md#if-a-tool-cannot-read-a-site) receive **all queries** for the selected path on that tool version, not just the one that failed. Choose only an equivalent public source you trust. Vici saves the two paths locally, not the queries. Both origins need permission. On desktop, native access to each site needs an explicit decision. A file supplied once goes to the tool, which can copy its contents into shared records. The choice itself is not a new permission.
- **Not now** pauses requests until you interact with the tool again or reload. **Block** is remembered. Open ··· → **Permissions** to reconsider or revoke a decision. Revoking stops future use of that grant, including queued messages, jobs, model calls, automatic file additions and commands, not something already sent. Remembered approvals apply to that version, not future changes written by you or a model. Custom tools, even ones you made, need separate permissions to ask a model (including free models), make or change tools using a model, or see your model activity. **Allow once** covers one live subscription, not just the first update.
- [Auto-approve my tools](using.md#tool-permissions) opts into future versions saved under the current browser’s signing key, including generated code. Authorship is not a safety check. Shared records can trigger these tools. Trials, unsaved changes, borrowed libraries and unpinned library code do not get automatic approval. Local-network detection checks the hostname or literal address, not where DNS will resolve it. Automatically approved reads do not follow redirects. Keep this option off for sensitive canvases.
- A [Blueprint](using.md#passing-on-one-tool) is readable code, not proof of who wrote it. It can include libraries, example inputs and expected outputs, and optional sample records. Check them before sharing. The isolated preview has no model, live services, existing file bytes or permission store. It gets no canvas records unless you name one. Checking your saved examples is a separate choice with more data. Once accepted, the tool runs with access to shared records and can qualify for automatic approvals if you turn them back on.
- Tools share canvas records and can read attached files. A frame separates a tool from the rest of your browser, not from the shared data. Check who made a tool before trusting it with a website, model or commands. Commands need the extension. Adding files automatically is different from adding them after you press something. Built-in tools have some automatic access. A custom tool can move or close itself. Moving other tools, removing them and changing the shared theme each require separate permission. Agents have [separate controls](#what-agents-and-lent-models-can-do).
- [Microphone, camera and screen](using.md#microphone-camera-and-screen) need a fresh decision in the canvas, even if the browser remembers a site permission. The tool receives the chosen input, not the browser’s permission. A tool can copy or share what it receives. Only allow one you trust.
- A loop that never ends is stopped, and a tool that freezes is put to rest. Firefox and Safari need your help with that, see below.
- It cannot take your keyboard while you type somewhere else: you get it back at once, and a tool that keeps trying is put to rest. A new version that is still being tried out of sight loses it at once too, whether you are typing or not, and is turned away if it goes on. A field for a key keeps the keyboard until you leave it yourself, also while you copy the key in another window. In any other field, once you have paused for a second, a tool that was made to do harm could take it. To the page that looks the same as a screen reader moving on.

We tried 32 ways to get data out of such a frame in Chrome, and four ways to look up a name. None worked, and these attempts are part of [the automatic checks](develop.md#test-it).

**Firefox and Safari** cannot seal a frame that completely. There, a tool that somebody else wrote does not start before you say so. They also run the page and its tools as one program, so a tool that freezes without a loop holds up the whole page. Close the tab and open the canvas again, twice if need be: a tool that froze as it started is then at rest, and everything else works.

**Linux in the extension** runs inside the browser, in WebAssembly. It is not your computer, and sees none of its files.

## What agents and lent models can do

- **An agent** can read the canvas, write records and make tools. Before it reads from a website or sends something there, it waits for a yes, and what it sends goes out once at most. The owner can allow one site for good, and take that back where the agent is set up. A job for somebody who may only use the canvas makes no tools for everyone.
- **A model you lend** answers questions and nothing more. If the lent program is one that can also use tools, it is stopped the moment it reaches for one. Your own questions come first, nobody else can have more than eight waiting, and somebody who only looks cannot ask at all.
- **Your ChatGPT plan is never lent.** Nobody else in the canvas even learns that you have one.
- **[Claude Code](models.md#your-claude-account)** runs only for the local desktop window. Only an explicit sign-in starts Claude Code’s browser flow. Claude Code opens the browser, receives the callback and keeps the credentials. Vici checks the account type, discards sign-in output and does not read credential files. While signing in through Desktop you can’t start a Claude request in another window of that Desktop program. Starting a browser sign-in invalidates earlier request checks. For prompts it runs the installed program without a shell, in a fresh directory, with safe mode, no built-in tools, no slash commands, strict MCP configuration and session persistence off. It passes the conversation over standard input with file references escaped. With Claude selected, opening settings can ask Claude Code for model versions without a prompt or canvas data. Vici keeps only recognized model numbers from that list. During a request, only progress labels and character counts go to the window before the final answer, not partial code, thoughts or diagnostics. This is not an OS sandbox: trust the installed program, its environment and any organization-managed policies or hooks. Claude Code can send its own environment and usage information. See [Anthropic’s terms and authentication guidance](https://code.claude.com/docs/en/legal-and-compliance).
- **Heavy work for others** runs in a sealed frame too, and only starts after you agreed to help. All of it together takes at most half of your processor, however many canvases you are in, and none of it runs on for ever.

## What nothing protects you from

- **People you let in** can read and copy everything, and whoever may write can also fill the canvas with junk. What they change or remove can be brought back, but nothing can be unread. Choose them as you would for a shared folder.
- **The address you open.** Whoever controls a web page controls the program you get there. Open Vici only from an address or a machine that you trust. The desktop program and the extension carry their own code and do not depend on a web page.
- **A machine that holds something back.** It cannot change or invent anything, but it can leave out the newest changes for a while, until you meet somebody else who has them.
- **A web server in front of your machine that keeps quiet about who asks.** The desktop program trusts whoever sits at its own computer. [What such a server has to pass on](machines.md#a-web-server-in-front) is one line.
- **What a tool shows you.** It can be wrong, or say something misleading. The panel at the top left belongs to Vici itself, and no tool can cover it or change it.
- **A computer that is no longer yours.** Whoever controls it can read what you can.

## Found something?

Please report it privately: [how to](../SECURITY.md).
