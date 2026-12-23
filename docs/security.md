# Security

In short: only the people you invite can read a canvas. Nobody runs a server that could. Tools are sealed off from your computer and from each other.

**No outside expert has checked the cryptography yet.** Until somebody has, keep what must never leak somewhere else.

- [Who can read what](#who-can-read-what)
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
| **A sealed machine** | That a canvas exists, how much is written in it and when, and the network addresses that connect to it. It has no key |
| **Whoever serves the web page** | That somebody opens it. The part of a link that names the canvas and holds its key comes after the `#`, which browsers never send |
| **The public servers that help two homes meet** | Network addresses, and a number that means nothing to them. They are only used after you tick **It works in other places too** |
| **A model provider** | What you ask, together with the tools and records it is about, the last few things said in the chat, and the names of the people in the canvas. With a model on your own computer, none of that leaves it |

**Links.** An invite can be ended at any time, and says what its holder may do. Until it is ended, whoever has it can come in.

**Taking somebody out** changes the key of the canvas. They keep what they already had, and can open nothing that is written from then on.

**Erasing for good** removes something from the history itself. Every copy does it as soon as it hears of it. Somebody who has been offline since, or has kept a copy on purpose, still has it.

**On your own disk** the desktop program keeps its keys, and your ChatGPT sign-in if you have one, in files that only your user account can read. They are not encrypted, so protect the disk as you would for anything else.

## What a tool can do

Other people write tools, and so do models. That is why every tool runs in a frame of its own that is sealed:

- It has no network. It can reach a website only through the canvas, and you allow each site once for each tool.
- It cannot see other tools, the page around it, your files, or anything stored in your browser.
- Your model, commands, agents, files that it adds by itself, and changes to the canvas each need your yes the first time.
- A loop that never ends is stopped, and a tool that freezes is put to rest. In Chrome, no tool can take the keyboard from you while you type in another.

We tried 32 ways to get data out of such a frame in Chrome, and four ways to look up a name. None worked, and these attempts are part of [the automatic checks](develop.md#test-it).

**Firefox and Safari** cannot seal a frame that completely. There, a tool that somebody else wrote does not start before you say so.

**Linux in the extension** runs inside the browser, in WebAssembly. It is not your computer, and sees none of its files.

## What agents and lent models can do

- **An agent** can read the canvas, write records and make tools. Anything that reaches outside waits for the yes of whoever owns it, and is done once at most.
- **A model you lend** answers questions and nothing more. If the lent program is one that can also use tools, it is stopped the moment it reaches for one.
- **Your ChatGPT plan is never lent.** Nobody else in the canvas even learns that you have one.
- **Heavy work for others** runs in a sealed frame too, takes at most half of your processor, and only starts after you agreed to help.

## What nothing protects you from

- **People you let in** can read and copy everything. Choose them as you would for a shared folder.
- **The address you open.** Whoever controls a web page controls the program you get there. Open Vicus only from an address or a machine that you trust. The desktop program and the extension carry their own code and do not depend on a web page.
- **A machine that holds something back.** It cannot change or invent anything, but it can leave out the newest changes for a while, until you meet somebody else who has them.
- **What a tool shows you.** It can be wrong, or say something misleading. The panel at the top left belongs to Vicus itself, and no tool can cover it or change it.
- **A computer that is no longer yours.** Whoever controls it can read what you can.

## Found something?

Please report it privately: [how to](../SECURITY.md).
