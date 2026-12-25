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
| **A sealed machine** | That a canvas exists, how much is written in it and when, and the network addresses that connect to it. Whoever comes shows it a new number each time, and not who they are. It does know the admins, as numbers without a name, because it lets nobody else change the lock or erase something. It cannot read what is written |
| **Whoever serves the web page** | That somebody opens it. The part of a link that names the canvas and holds its key comes after the `#`, which browsers never send |
| **The public servers that help two homes meet** | Network addresses, and a number that means nothing to them. They are used for a canvas once somebody in it has ticked **It works in other places too**, and by whoever opens a link to it |
| **A model provider** | What you ask, together with the tools and records it is about, the last few things said in the chat, and the names of the people in the canvas. With a model on your own computer, none of that leaves it |

**Links.** An invite can be ended at any time, and says what its holder may do. Until it is ended, whoever has it can come in.

**Taking somebody out** changes the key of the canvas. They keep what they already had, and can open nothing that is written from then on. They can still notice that the canvas goes on: a machine that keeps it tells them that the lock was changed, and by which admin, and at the public servers they see that somebody is there.

**A saved copy** has a key of its own, which opens that one canvas. Under your name in the panel you see since when there are such copies, and can end them. **Copies saved before version 0.0.7** hold your own key for *all* your canvases: delete them, or keep them like a password, and save new ones.

**Erasing for good** removes something from the history itself, and from everything that a browser keeps so that a long canvas opens quickly. Every copy does it as soon as it hears of it. Somebody who has been offline since, or has kept a copy on purpose, still has it.

**On your own disk** the desktop program keeps its keys, and your ChatGPT sign-in if you have one, in files that only your user account can read. They are not encrypted, so protect the disk as you would for anything else.

## What a tool can do

Other people write tools, and so do models. That is why every tool runs in a frame of its own that is sealed:

- Use the canvas permission card to allow a website once or for this tool. Reading and sending have separate permissions. Even a read sends the address, including any query. A site permission covers its origin, not the accuracy of a filter. You can pin exact GET addresses in [Examples](using.md#checking-a-change).
- **Not now** pauses requests until you interact with the tool again or reload. **Block** is remembered. Open ··· → **Permissions** to reconsider or revoke a decision. Revoking stops future use of that grant, including queued messages, jobs, model calls, automatic file additions and commands, not something already sent. A different author's version has to ask again.
- Tools share canvas records and can read attached files. A frame separates a tool from the rest of your browser, not from the shared data. Check who made a tool before trusting it with a website, model or commands. Commands need the extension. Adding files automatically is different from adding them after you press something. Built-in tools and your own tools have some automatic access, including changing the canvas. Agents have [separate controls](#what-agents-and-lent-models-can-do).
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
