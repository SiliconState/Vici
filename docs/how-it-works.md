# How it works

Vici has no server that owns your canvas. Every computer in it has all of it, and any of them can go away.

```text
   Browser              Desktop program         Chrome extension        Sealed machine
   a link, nothing      one file, keeps it      with a small Linux      600 KB of Rust,
   to install           on your disk            inside                  has no key
        │                     │                       │                       │
        └─────────────────────┴──── straight to each other, ─────────────────┘
                                    or through whoever reaches both
```

## A canvas is a history

Everything that happens is a change: a new tool, a task that moves, somebody who comes in or is taken out. Each change

- is signed by whoever made it,
- names the changes it follows, by their fingerprints,
- is sealed with the canvas's key.

The canvas you see is the sum of these changes. Two copies that have the same ones show the same canvas, in whatever order they arrived. So there is no version in the middle that is the true one, and nobody has to be online for you to work.

It also means that nothing is lost by accident. Undo, looking back and earlier versions of a tool are not extra features. They are the history, read in another way. So is the chat: a request, its answer and the tool that came of it are one change, signed by whoever asked.

**When two people change the same thing,** changes to different fields are both kept. Of two changes to one field, every copy picks the same one, and the other stays in the history. Text that several people type at once is joined letter by letter.

**A long history stays quick.** On an ordinary PC, a canvas with 10,000 changes shows its tools after 0.4 seconds, and one with 30,000 after a second. What a browser has checked once it keeps beside the history, as sealed pieces, so the next time it is 0.3 and 0.5 seconds. On a processor that is four times slower it is 0.9 and 4 the first time, and 0.6 and 1.2 from then on. The history of 10,000 changes takes 6 MB, and its pieces another 3.

**Many tools stay quick too.** What is in sight starts first, and the others behind it, a few at a time. On a canvas with a hundred tools, those in front of you are there after half a second.

## How computers find each other

Whatever is nearest is tried first:

1. **Two tabs, or a program on the same computer.** They talk directly.
2. **The same house or office.** Browsers draw a direct line to each other (WebRTC).
3. **A machine that both can reach,** if one of you has added one.
4. **Different places.** If discovery is enabled, the copies exchange sealed messages through meeting servers, usually public WebTorrent trackers. The meeting servers see addresses and a shared identifier. Browsers try to establish a WebRTC connection.
5. **Two networks that allow no direct line.** A third person or a machine that reaches both sides can pass changes along. A sealed machine can do this without reading them. For live WebRTC connections you can also [configure your own TURN relay](machines.md#reaching-it-from-elsewhere).

## Keys and doors

- **The canvas's key** opens its contents. When somebody is taken out, there is a new one, and everybody who stays gets it, sealed for each of them.
- **A link** holds an address, the key of the day and an invitation. The invitation has two halves, and the public one is written into the canvas. That is why somebody can come in while nobody is there to open, and why a link can be ended.
- **A machine without a key** still has to tell members from strangers. Whoever has the key can prove it, without saying who they are: each visit goes by a number of its own. Only the admins are known to it, as numbers without a name. When one of them changes the lock or erases something, it checks the signature.
- **Somebody who was away** while the key was changed gets the new one from anybody they meet, because it was sealed for everyone who stayed.

## Tools

A tool is one HTML page in a sealed frame. It talks to the canvas through one channel, and each request on it is checked: what it asks for, whether it may, and whether you agreed.

When a model makes or changes a tool:

1. It gets your words, the last few things said in the chat, a short guide, what is on the canvas, and what the records look like.
2. Its answer is tried out first in a frame that you do not see, with your real data and with nothing being saved.
3. If something fails there, the model reads what went wrong, with the line, and mends it.
4. Only then does it take the place of the old version, and what you had typed or ticked in that one moves along.

If the request is several things, the model says so instead of doing them: one line for each. Every line then goes through these steps by itself, at the same time as the others, and becomes a change of its own. No word in the request sets this off. It is for the model to see.

All of this is written down as it happens, for whoever asked, and kept in their browser: that is what the chat unfolds. The words that were sent are not kept with it, because they contain samples of the records, and those can be erased.

Changes by hand go the same way: you see your version as you write it, and the others see it when you save.

## Models

No provider is built in. A model is anything that takes a question and gives back words: a server that speaks the common chat format, Anthropic's own format, Ollama's, your ChatGPT plan through the desktop program, or any command that prints an answer. Automatic selection prefers a nearby model. A request started locally stays local on retry. A selected route is not replaced if it disappears. See [model settings](models.md) for device-only requests and context choices.

**Reloading during Make.** The original tab keeps a receipt in session storage: a turn ID, fingerprints of the route and context, and, for repairs, the extra exchanges needed for that round. The browser’s service worker can hold the call and its result in memory, not in the offline cache. A connected machine or the extension’s engine can also own the call. On reload the tab asks for the same turn by ID, not another generation. If it can’t find it, or the context has changed, the request is left for you to check. Unlike an agent job, a browser turn does not survive losing the worker that runs it.

## Agents and jobs

A job writes down each step before it takes it, in the canvas's own history. If the machine stops in the middle, it goes on from there, or another machine of yours does. A step that reaches outside is never repeated blindly: if nobody can say whether it happened, you are asked.

This is the rule that [Spindle](https://github.com/SiliconState/Spindle) is built on. The Chrome extension has [Wasm Spindle](https://github.com/SiliconState/WASM_Spindle) inside, which is where its Linux comes from.

## Heavy work

`space.spread` sends a function and pieces of work to every computer that helps, runs it there in a sealed frame, and puts the answers back in order. A computer that is slow or goes away loses its piece to another one. Answers from other people's computers are checked now and then by working them out again.

**Want to look inside?** [Where everything is](develop.md#find-your-way).
