# Writing tools

A tool is one page of HTML with its own CSS and JavaScript. There is nothing to build and no framework to learn. It finds two objects already there: `space`, which is everything on the canvas, and `piece`, which is the tool itself.

This is what models write when you ask for something. Open the code of any tool (right-click it, **See its code**) and you can write it yourself. The editor suggests everything on this page as you type.

- [A complete tool](#a-complete-tool)
- [Records](#records)
- [People, live](#people-live)
- [Text and files](#text-and-files)
- [Live input](#live-input)
- [Models, the web, Linux, agents](#models-the-web-linux-agents)
- [Heavy work](#heavy-work)
- [The tool itself](#the-tool-itself)
- [The look](#the-look)
- [Rules, and what a tool cannot do](#rules-and-what-a-tool-cannot-do)
- [Tools that run the canvas](#tools-that-run-the-canvas)

## A complete tool

A packing list that everyone in the canvas shares, live. Make any tool, open its code, and put this in its place:

```html
<style>
  form { display: flex; gap: 8px; margin-bottom: 14px }
  input[name=what] { flex: 1 }
  label { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-top: 1px solid var(--line) }
  small { margin-left: auto; color: var(--muted) }
  .done span { color: var(--muted); text-decoration: line-through }
</style>

<form><input name="what" placeholder="What do we need?"><button class="primary">Add</button></form>
<div id="list"></div>

<script>
  const list = document.querySelector('#list')

  document.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    const what = e.target.what.value.trim()
    if (what) space.add('item', { what, packed: false })
    e.target.reset()
  }

  space.watch('item', (items) => {
    list.replaceChildren(...items.map((item) => {
      const row = document.createElement('label')
      row.dataset.record = item.id
      row.classList.toggle('done', item.packed)
      row.innerHTML = '<input type="checkbox"><span></span><small></small>'
      row.querySelector('input').checked = item.packed
      row.querySelector('input').onchange = (e) => space.set(item.id, { packed: e.target.checked })
      row.querySelector('span').textContent = item.what
      row.querySelector('small').textContent = item.$by
      return row
    }))
    if (!items.length) list.textContent = 'Nothing yet. Add the first thing.'
  })
</script>
```

That is all of it. It is shared, it works without a connection, two people can use it at once, and undo works. None of that needs a line of code.

## Records

Everything a canvas knows is a record. A record has a **kind**, which is one lowercase word that you choose, and any fields you like.

```js
const id = space.add('task', { title: 'Buy milk', done: false })
space.set(id, { done: true })
```

| Call | What it does |
| :--- | :--- |
| `space.watchChanges(kind, run)` | calls `run(ids)` with existing IDs, then only the changed IDs per batch. Read each with `space.get(id)`; a removed one gives `null`. Returns a function to stop listening. |
| `space.watch(kind, run)` | calls `run(records)` now, and after every change by anyone. Draw from here |
| `space.watch(id, run)` | the same for one record: `run(record)`, or `null` before there is one |
| `space.add(kind, fields)` | makes a record and gives back its id, such as `task:x81k2m0q` |
| `space.set(id, fields)` | changes only the fields given. A field set to `null` goes away |
| `space.set({ id: fields, … })` | changes several records as one step, which is also one step to undo |
| `space.remove(id)` | takes a record away. Undo brings it back |
| `space.list(kind)` | all records of a kind, oldest first |
| `space.get(id)` | one record, or `null` |

A record as you get it: `{ id, …your fields, $by: 'Ana', $at: 1760000000000 }`. `$by` is who made it, and `$at` is when. Where an id is asked for, the whole record will do as well.

**For a single thing**, such as settings or a score, choose the id yourself: `space.set('game:main', { turn: 1 })`.

**A number that people add to,** such as a count, points or money, should not be one field: two who add at the same moment would each write their own total, and one of them would be lost. Make every time a record, and work the total out:

```js
button.onclick = () => space.add('visit', { n: 1 })
space.watch('visit', (all) => { total.textContent = all.reduce((sum, v) => sum + v.n, 0) })
```

**Tools work together** by using the same kinds and fields. A calendar that watches `task` shows what is on the board. Before you invent a kind, see what is there.

**Two people at once:** if they change different fields, both changes stay. If they change the same field, everybody ends up with the same one of the two, and the history has both.

`watch` gives back a function that stops it. So does everything else here that calls you back.

## People, live

| Call | What it does |
| :--- | :--- |
| `space.me` | who uses the tool here: `{ id, sid, name, color, role }`. Read it again inside `space.people` to pick up a new name or role. Disable shared edits for a `viewer`, not reading or navigation |
| `space.people(run)` | everyone in the canvas, now and after every change: `[{ name, color, me, here, role }]` |
| `space.chat(run)` | everything that was asked for and said here, from the first day on, and what came of it: `[{ by, color, at, text, says, made }]`. What is only for one person is not in it. A request that was several things has them in `parts` |
| `space.thinking(run)` | how this person's own requests are being worked out, live, the oldest first: `[{ id, text, on, state, steps }]`, and each step is `{ do, name, text, on, ok }`. `do` is `read`, `think`, `write`, `try`, `tell`, `ask` or `share`. The canvas asks before a custom tool receives a live subscription, even if you made it. A trial gets an example, not real requests |
| `space.say(topic, data)` | reaches everyone at once and is not kept. For pointers, games, a wave |
| `space.hear(topic, run)` | hears it: `run(data, from)`, where `from` is `{ name, color }` |

Colour on the canvas belongs to people: use `person.color` where something is somebody's.

## Text and files

**Long text** that several people may write at once needs one attribute and no code:

```html
<textarea data-text="note:plan.body"></textarea>
```

It fills and saves itself, and everybody's letters end up in the right place.

**Checkboxes** can show a true/false field that already exists on an ordinary record:

```html
<label><input type="checkbox" data-field="task:1.done"> Done</label>
```

Use `kind:id.field`, with a lowercase kind and a field name like `done` or `is_ready`. This watches the record and changes just that field when you tick it. You don’t need a separate click handler. The usual undo and sharing rules apply. It’s disabled for viewers, missing records and non-boolean values. On older clients it’s just a checkbox; use `space.watch` and `space.set` instead if those clients must be able to edit it.

**Files** stay with the canvas. Each is also a record: `{ id: 'file:…', name, type, size }`.

| Write | What it does |
| :--- | :--- |
| `await space.addFile(file)` | keeps a `File` or `Blob`, from an input, a drop or a paste, and gives back its id |
| `<img data-file="file:…">` | shows it. Also for `<video>` and `<audio>`. Only this attribute, without a `src` |
| `<a data-file="file:…">` | saves it to the person's computer |
| `space.list('file')` | all files in the canvas |
| `await space.openFile(id)` | one of them, to read |
| `space.saveFile(id)` | offers the person a copy to save |

## Live input

In a click handler, use `await navigator.mediaDevices.getUserMedia({ audio: true })` for the microphone, `{ video: true }` for the camera, or request both in **one** call. For a tab, window or screen, use `await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })`. The browser chooses what to offer; shared sound is optional and is not the microphone. Feature-test these methods first. Show the error if the request fails and offer a file input as an alternative.

Ask directly from the button. Don’t gate the request on device lists or the frame’s permissions policy: the frame itself has no direct device access. Inside the tool, microphone and camera permission queries report `prompt` for the canvas’s one-time choice, not the site’s saved permission. Report the error message rather than guessing the cause from its name.

For dictation in browsers that support speech recognition from an audio track, use `window.SpeechRecognition || window.webkitSpeechRecognition` and call `start()` from the button. No separate microphone check is needed. If the tool already has a live microphone stream, dictation uses it and leaves it for the tool to stop. The browser may use an online speech service. Offer a text field for system voice typing where speech recognition isn’t available.

You get a `MediaStream` from `getUserMedia` or `getDisplayMedia` for Web Audio, a video element or `MediaRecorder`. Listen for `ended` on the tracks. When finished, call `stream.getTracks().forEach(track => track.stop())`. One capture at a time per canvas tab. The canvas asks each time. Code checks and saved examples cannot open devices. Do not save or share the result without asking.

The canvas passes along common audio processing and video size, frame rate and facing preferences, not device identifiers or advanced controls. The tracks are rebuilt in the tool, so their settings are not the original hardware settings. Files, drag and drop, pointer, touch, keyboard and gamepad input do not use this path.

**For hosts:** serve the built files together over HTTPS (localhost also works). Keep `microphone=(self), camera=(self), display-capture=(self)` in the canvas page’s `Permissions-Policy` alongside the existing `unload` rule. A stricter policy upstream can still block capture. Open the canvas as a top-level page. The tool has an opaque origin: adding `allow="microphone"` to its iframe alone cannot give it direct access. Keep the sandbox intact. The canvas opens the source and sends samples and pictures only to the approved tool.

## Models, the web, Linux, agents

These reach outside of the canvas, so the person is asked before a tool may do them.

| Call | What it does |
| :--- | :--- |
| `await space.ask(text)` | asks this person's own model with permission, even for a free model, and gives back its answer |
| `await space.ask(text, { json: true })` | the same, as a value |
| `await space.ask(text, { onText })` | hands you the words as they come |
| `await space.fetch(url, options)` | the web, like `fetch()`. Reading and sending need separate permissions for each origin |
| `await space.run(command)` | a Linux command, and gives back `{ ok, output }`. Only in the Chrome extension |
| `await space.hand(agent, text)` | gives a job to an agent by its name, and gives back the id of the job |
| `space.watch(job, run)` | how the job is doing: `state`, `step` and `says` |
| `space.open(url)` | offers to open a page in a new tab |
| `await space.build(text)` | has the person's model make or change a tool, with separate permission from asking a question or changing the layout |

For a web read, preserve the requested address and filters, check the HTTP status and validate the response before replacing a good result. Show when the data was last updated and offer a retry with the same URL. A browser network error can mean a lost connection, a wrong address or a site refusing cross-origin reads (CORS). Never invent a result or forward the URL to a proxy. For public HTTPS GETs without headers or a body, the person using the tool can [supply a file once or choose an equivalent source](using.md#if-a-tool-cannot-read-a-site). Handle that response just like the original one. If the format or query syntax differs, change the tool instead.

In the local owner's desktop window, the same `space.fetch()` call can use the bundled program instead of browser networking. No tool changes or detection are necessary. Use the final URL: desktop does not follow redirects. A site’s HTTP errors are normal responses; a network failure is not proof a send didn’t arrive. Never retry a send automatically.

- Public HTTPS on port 443 supports GET, HEAD, POST, PUT, PATCH and DELETE. Public HTTP on port 80 is limited to plain GET and HEAD. Other ports and recognized local addresses use the browser.
- Any custom header, body or method other than GET or HEAD needs send permission. Supported headers: Accept, Accept-Language, Content-Type, If-Modified-Since, If-None-Match, Range, Authorization and X-API-Key. Desktop sets its own User-Agent (`Vici/` and the version number). Do not put secrets in tool code, URLs or canvas records.
- Limits: 1 MB of text sent, 25 MB returned, 20 seconds per request and four concurrent requests per desktop program. A window can hold up to 16 more reads for up to 20 seconds, rechecking permission before dispatch. Sends never wait in this queue. No browser login, cookies or automatic redirects. Desktop accepts uncompressed responses and exposes only Content-Type, Content-Length, Content-Language, Content-Range, Cache-Control, ETag, Expires, Last-Modified and Retry-After.

## Heavy work

```js
const answers = await space.spread(tiles, (tile, data) => render(tile, data), {
  data: { zoom },
  onPart: (answer, i, { done, of }) => draw(i, answer),
})
```

`spread` works out many things on many computers: this one first, then those of others who help. The function travels to them, together with the values and helper functions it uses. It cannot draw or reach the page. It gives back an answer, and `onPart` draws it.

It is at its best with 50 to 2,000 items that take 10 to 300 ms each. Answers can be numbers, text, lists, objects and typed arrays. To end it early, keep the promise, `const job = space.spread(…)`, and call `job.stop()`.

Use `{ localOnly: true }` to keep both work and inputs on this device. For a time budget add `timeout` in milliseconds, or pass an `AbortSignal` as `signal` and abort when the input changes. Stopping rejects with `AbortError`; `job.partial()` gives a snapshot of delivered answers in input order, with holes where there is no result yet. Keep the best candidate in `onPart`. Discard it on input changes. The timer starts in the host and is not a real-time guarantee.

## The tool itself

| Call | What it does |
| :--- | :--- |
| `piece.keep({ filter: 'mine' })` | remembers something for this person only, such as an open tab |
| `piece.kept` | what it remembered: `piece.kept.filter` |
| `localStorage` | works as in any page, and is kept in the same way: for this person, in this tool. Both together hold up to 500 KB |
| `piece.change(text)` | has the person's model change this very tool |
| `piece.size(width, height)` | makes it larger or smaller, for everyone |
| `piece.rename(name)` | gives it another name |
| `piece.name`, `piece.id` | what it is called, and its record in the canvas |

## The look

Plain HTML already looks right: buttons, fields, tables and headings are styled. The class `primary` makes the main button.

Use these variables instead of colours of your own, and the tool fits the canvas by day, by night, and in any look somebody gives it:

| Variable | What it is for |
| :--- | :--- |
| `--card` | the background of a tool |
| `--ink`, `--muted` | text, and quieter text |
| `--line`, `--wash` | hairlines, and a quiet fill |
| `--accent`, `--on-accent` | the main button, and what is written on it |
| `--good`, `--warn`, `--bad` | green, amber and red, where they mean something |
| `--font`, `--mono`, `--round` | the two typefaces, and how round corners are |

A tool should work from 320 pixels wide and up, and scroll inside itself.

**The whole screen.** Anybody can [give a tool their whole screen](using.md#as-large-as-the-screen), so it needs no button for that. A field with a size of its own is then shown larger, as far as all of it can still be seen. A field that takes its size from `innerWidth` and `innerHeight`, and is drawn again on `resize`, has the whole screen to draw on.

## Rules, and what a tool cannot do

Every tool runs in a sealed frame. It cannot see other tools, your files or the page around it, it keeps things only through `space` and `piece`, and it reaches the network only through `space`.

- **Put `data-record="…"`** on the element that shows a record. If the list is drawn anew while somebody is typing in it, in whatever order, their words and their cursor stay with that record.
- **Give each field a `name`,** an `id` or a `placeholder`, and keep it from version to version. By that Vici finds the field again when your next version comes in while somebody is writing, and their words go on there. What stands in a `type="password"` field never goes over.
- **Show text from records with `textContent`**, or escape it. Others wrote it.
- **Change records when a person does something,** not inside `watch`. A tool that writes whenever it is told of a change would go round in circles, and is stopped.
- **`Ctrl+Z` takes back the person's last change on the canvas.** A tool with an undo of its own, such as an editor, calls `event.preventDefault()` on that key, and then only its own happens. While somebody types in a field, the key takes back letters there, as everywhere.
- **No `alert`, `confirm` or `prompt`,** and no modules or imports.
- **Libraries** come as a classic script tag from cdn.jsdelivr.net, unpkg.com or cdnjs.cloudflare.com. They are fetched once and stay with the tool: `<script src="https://cdn.jsdelivr.net/npm/…"></script>`.
- **WebAssembly works.** Drop the `.wasm` file on the canvas and read it with `space.openFile`.
- **Loops that never end** are stopped, and a tool that freezes is put to rest. In Chrome neither can take the canvas with it. In Firefox and Safari a tool that freezes without a loop, for instance in a library, holds up the page until you close it. If it froze as it started, it is at rest once you open the canvas again, the second time at the latest.

## Tools that run the canvas

The bar at the bottom, the people at the top and the background are tools too, and can be changed or replaced like any other. For them there is a little more:

| Call | What it does |
| :--- | :--- |
| `space.pieces(run)` | the tools on the canvas, and where they stand |
| `space.work(run)` | what is being made right now. Only Vici’s unmodified bar receives requests marked **Only for me** |
| `space.stop(id)` | stops one of those |
| `space.camera(run)`, `space.theme(run)` | where one is looking, and the look in force |
| `space.show(id)`, `space.aim(id)` | goes to a tool, and makes it the one that is meant |
| `await space.use('Board')` | puts a ready-made tool on the canvas |
| `space.place(id, { x, y, w, h })`, `space.close(id)` | moves a tool, or takes it away. For other tools each action needs its own permission |
| `space.style({ accent: '#0a66d0' })` | changes the look of the whole canvas, with permission |
| `space.panel('people')` | opens the canvas's own panel: `people`, `model`, `machines` or `back`. With `chat` it opens the chat, and with `thinking` it shows in it how the requests were worked out |

If a new bar does not work, the panel is always there: hold `Escape`, or press the name at the top left. **Plain bar and background** puts the first ones back.
