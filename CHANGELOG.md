# Changelog

## 0.0.13 (2027-01-01)

- Desktop recovery shows the dates and change counts for canvases with the same name. You can add missing canvases from an older browser profile without replacing memberships already on this computer.
- Tool updates keep Board columns in place. **Stop** disappears once it’s too late to cancel a reply being saved.
- Canvas settings open as a short list with the current model in view. Unfold **Model** to switch or adjust effort. **Providers**, **Other models** and **Privacy & context** keep less-used choices out of the way.
- In Desktop, **Model → Exact version** can request Opus 5.6, Sonnet 5.6, Haiku 5.5 or Fable 5.2, even when your installed Claude Code still defaults to an earlier version. Access depends on your plan.
- Desktop shows version numbers from Claude Code when available. Chat uses the version reported for that answer. The bar shows elapsed time and progress instead of just “Waiting for Claude”. Long answers can continue past ten minutes while Claude is making progress.
- In your own Desktop window, tools can read public sites directly without browser cookies or CORS. Look for **using Vici Desktop?** on the permission card. This is separate from browser access and auto-approval. A network error doesn’t mean you denied a request.
- **Model → Continue with Claude** in Desktop uses your existing Claude Code sign-in or opens your browser to sign in. No terminal or pasted codes. If sign-in expires, sign in beside the failed request without losing your draft. Start with Default or pick Opus, Sonnet, Haiku or Fable and set effort up to Max for each. Claude Code is never selected automatically or lent to others. Plan limits and extra usage charges may apply.

## 0.0.12 (2026-12-27)

- Vici now uses the [Apache License, Version 2.0](LICENSE). Earlier releases keep their original terms.
- Switch between DeepSeek **Flash** and **Pro** on one line with one key. The **Effort** slider goes up to **Max** on both.
- **Connection options** has labeled relay fields with room between them. Username and password sit side by side when they fit.
- **Versions** can send or review a Blueprint with saved libraries, optional samples and Examples. Compare an update or a personal proposal and try it offline before accepting it.
- Preview a CSV or JSON table before adding records, keep a browser-only note, or save one verified record as a printable page. **Review records** can start a request about one row. Choose a file by ID or try a local **Example** before keeping it.
- **Open on phone** offers a shortcut or an explicit invitation to join the canvas and open the selected tool Large. The shorter tool menu groups **Code & checks** and **Organize**.
- **Steer** one Make request or one part at a time, as often as you need. Concurrent requests keep separate drafts. Small screens have more room for chat, questions and dialogs.
- When a browser can’t read a site, **Permissions** lists failed reads by their full address, including filters. Choose a one-time file, a compatible HTTPS source or a draft to change the tool. No automatic forwarding.
- Answer simultaneous questions separately, check a machine’s status or bind a checkbox to a true/false field.
- Fixed duplicate drops on Files, grouped text undo, a late jump back into history, the audience of a returned draft, and missing records on follow-up requests. Repair details no longer stay in the saved summary.
- Browser lending and help for others last until the tab closes or reloads. Turning either off stops it in other tabs here. **Permissions** shows automatic use and lets you block it. A personal Make no longer publishes new libraries.
- Desktop recovery starts on a canvas you can open and remembers your choice while the list updates. Make, Look back and Undo keep a tool’s saved library versions with its code, even when only a library changed.
- Make checks a bounded sample once per kind. Catching up on a short run of changes and moving a canvas between sites take less work.

## 0.0.11 (2026-12-26)

Vici 0.0.11 was released under the [GNU Affero General Public License, version 3 only](https://github.com/SiliconState/Vici/blob/v0.0.11/LICENSE). The desktop remembers your identity and canvases across browser changes. Tools ask before using more of your computer or changing the canvas.

- The **Model** panel remembers reasoning effort per model. Preview and **Saw** show the request, including the level used after a fallback.
- Tools can dictate from an approved microphone track in supporting browsers. **Stop** releases capture. The canvas explains browser and device errors separately.
- Custom tools ask before using a model, seeing live model activity, moving or removing other tools, or changing the shared theme. New versions ask again by default. **Auto-approve my tools** is an optional setting for this canvas in this browser.
- **Machines → Connection options** supports a browser-local TURN relay. The desktop pairing endpoint is restricted to local clients. Supported clients use hybrid key exchange for desktop pairing, plan sign-in messages and desktop HTTPS. Canvas keys and formats are unchanged.
- The desktop keeps a separate window profile per browser family and can recover the local identity and canvas list. See [upgrading an existing desktop](docs/machines.md#recover-a-desktop-window) before joining as a new member.
- Undo includes removal-only changes. Notes selects new pages immediately. Board protects claimed examples. Separate starter lists no longer depend on the next free number; copying explains shared records. Decide separates new questions and checks ballots again when options change. Viewer controls reflect read-only access.
- Combine requires one new tool. Make checks ambiguous targets and conflicting replies, prioritizes named record IDs and distinguishes individual trials from a working connection. Examples can check whole lines, and **Check a connection** runs a button and reader on copies.
- Find can show a record even without a matching view. Files distinguishes same-name attachments. Review shows export eligibility and warns about stale lists. Sharing personal code and restoring a canvas ask before replacing shared work.
- When a direct connection drops, Vici checks whether the other person is still reachable through another peer or machine before marking them away.
- Desktop builds compress static pages and scripts once at build time. Node uses native base64url conversion for file transfers.
- The download page links to the matching source and licences. Publishing checks staged files against the build inventory.

## 0.0.10 (2026-12-25)

You can see how a model came to its answer: what it was given, what it thought, and every single thing it changed. One request can ask for several things, and they are done at the same time. And a model on your own computer gets to use all the room it has.

**See how it was done**
- **Press the line over an answer in the chat,** and you see what the model was given, what it thought, wrote and tried, what went wrong and what it was told then, also while it is at it. **Show thinking** does that for every answer, or say so in the bar. An agent's steps are there too
- **See what was changed.** Each edit to a tool stands by itself: what was there, what is there now, and the words that differ. A tool that is mended is compared with the last try. New code has its colours, and what a model was given is sorted into its parts, with all of it word for word at the end
- **Only you see how yours was done,** and it stays in your browser. When you come back later, **Saw** still opens: your words, the tools and how many records there were, but not what was in them
- **The eye beside a draft** shows what will be sent at the end of the chat, where the request will stand, and follows while you write. It was a window of its own
- **A tool can show it in a way of its own,** with `space.thinking`. If somebody else made the tool, it has to ask you first

**Asking for things**
- **Several things in one request** are done at the same time. The model sees that they are several, and each part stands under the request with how far it is, a stop of its own and its own result. Two tools that are made at once no longer end up in the same place
- **When the model asks you something,** that is an answer like any other, and what you say next is taken for the reply. Until now it looked as if the request had failed
- **You see what came of it:** whether a model answered, made a tool or met your saved examples. A request that fails at once stands in the chat at once
- **Requests from links** stay whole, and apart from what you have not sent yet
- **Clearing the tool in the bar** with × keeps it cleared, and a draft that is only for you stays that way

**Models**
- **A model at home with a lot of room gets to use it.** Vici finds out how much llama.cpp was started with, and lets it read that much of a large canvas. Until now every model at home got to see the same small part. **Read more of a large canvas**, under **Model**, changes that for each model. If it does only a few things at a time, the parts of a request wait their turn
- **You choose where your words go:** only to models on this device, or without what is in the records. When a model you chose is missing, your request no longer goes elsewhere. The choice holds in all your tabs
- **A tool that may ask a free model** cannot fall back to one that costs something

**When the page is loaded again**
- **Agents' jobs** are there again, with their controls, and a tool that is being made goes on where it was, without asking the model twice

**Numbers and lists**
- **A number you mark and type over is replaced,** also when somebody changes the list just before your first digit. Until now the new digits could end up beside the old ones, so that 12.5 became 312.5. And when somebody puts a number back to what it was before you changed it, you see that too

**Trying a change, and taking it back**
- **Compare a change** on a copy that is thrown away afterwards, before you accept it. On the web, a tool that needs Linux no longer passes its trial by pretending that it worked
- **Stop** also stops what is still waiting to be saved. Switching to **Only for me** during a trial keeps the change from the others, and once the examples have changed, the old trial no longer counts
- **A change that you have tried** cannot replace a newer version of your own from another tab

**What tools may do**
- **Microphone, camera, and a screen, window or tab you choose:** a tool can ask for them. You allow it once, and stop it from the canvas. It never carries over to a new version, or to the next time you load the page
- **Allow something once,** dismiss it for now, or change what you have allowed before. When you take it back, whatever was still waiting for it stops as well

**Records, files and invitations**
- **Records and files** stand in rows with some space around them, and those with the same title show their IDs. You can go through records, settle decisions that contradict each other, and export only the rows that are current and checked
- **Choose who an invitation is for** before you make the link, or send just a file. A copy says which attachments are missing, and is checked when it is opened
- **On a phone,** forms have more room, and so do your words when a tool has a long name
- **For whoever writes tools:** a tool can follow which records have changed, and do heavy work on this device with a time limit

## 0.0.9 (2026-12-24)

Whoever writes in a list that others change too keeps their words, their row and their numbers. On an iPhone, a tool that freezes no longer locks you out of your canvas. And what you ask for only for yourself stays only yours. Everything new since 0.0.6 was read once more for this, line by line, and nearly all that is checked in Chrome was tried in Firefox and in the engine of Safari too.

**Writing in a list that others change too**
- **Your words stay in your row,** whatever others do with the list, and however the tool draws itself. Until now they could land in somebody else's row and write over what stood there
- **`×` and a tick are about the row you pressed,** and about no other, also if the list moves in that very moment, or a blink before, when your mouse was on it already. Such a press could hit another row, or do nothing. The same goes for the space bar
- **A number comes out as you typed it.** In a list, 12.50 could become 0.215 or 1250, even with nobody else there
- **The first press counts,** also right after you have changed a text, and a click or `Tab` leads into the next field. Until now it often took a second one. `Enter` in an outline leads to the new line
- **What you have typed and not saved yet** is not written over by what others change, also when you have gone on to another field, and half a sentence is not saved just because somebody else has changed something. If somebody removes the row you are writing in, it stays removed, and you can copy your words
- **A form is empty once it is sent.** A chat shows its newest line, and a list stays where you have scrolled it
- **Tools that draw themselves every second,** or with every letter, can be typed in. A list of choices stays open, a day can be typed, and Japanese and other writing that takes several keys for one letter works in every list

**In Firefox and Safari,** so on every iPhone
- **A tool that freezes as it starts** no longer keeps you out of your canvas. Until now the page stood still each time you opened it. Now that tool is at rest when you open the canvas again, the second time at the latest, and has a button to run it again
- **In Firefox,** a canvas on the web can use Vici and the models on your computer. Until now it always said that your browser did not allow it. Safari allows that to no page from the web: now Vici says so, and what works instead
- **What goes wrong in a tool** is told in words again in Safari, so that a model can mend it. Work in many small steps is no longer stopped there as if it would never end
- **A click into the minutes of the timer** marks them in Safari, so that you can write over them. Until now a new number was added to the one that stood there. The same goes for a link you want to copy
- **A canvas that you had deleted,** and then went on with at an old address of Vici, comes along whole in Safari. Until now it could not be opened
- **At a web host of your own that shortens addresses,** as Cloudflare Pages does, Vici opens without a network too. Until now the tools stayed empty then

**Only for me**
- **What you ask for only for yourself** stays only for you: when you load the page again, when you press another tool, and when the tool it was for is gone. Until now it could turn into a request for everyone
- **The next request** is no longer for you alone just because the last one was

**When a tool changes while you are in it**
- **Your words go into the field they were meant for,** and into no other. If you undo the change, they are in it again, and they are saved when you press `Enter` or go on elsewhere
- **What you have chosen in a list or ticked** goes over as well, as long as you have not sent it. Nothing is done twice: not what was added when you left a field, and not a slider that somebody else has moved since
- **`Enter` presses nothing** in the new version that is called something else than what you had before you
- **What a tool keeps for you,** such as a high score, goes on from where it was at the last moment
- **The view stays where you have moved it,** and the cursor at its letter, also in text with a form of its own

**Looking back**
- **On a phone** you see what you are looking at. Until now the panel lay over all of it, and closing the panel led back to today
- **A tool as it was then** can no longer change anything today, such as its place, its name, the look or what it keeps for you
- **What you had begun to write** waits until you are back

**What you ask for**
- **With several tabs open,** no other tab makes a request again when the one that made it was closed, and one that takes long is not forgotten over all that is asked meanwhile
- **A message in the chat that could not be saved** is back in its field, and you read why
- **A new tool that does not know which record it should change** is mended while it is tried out. Until now its button did nothing, or left something in the canvas that was called “undefined”

**People and links**
- **You can change your name:** press it in the panel. All your devices go by it, and your cards and votes stay yours
- **A link of which a piece got lost,** or what stood in somebody's address bar, now leads to a word about what is wrong with it. Until now whoever came with it simply had an empty canvas of their own
- **Where a dozen people or more come in at the same moment,** everybody has a direct line to everybody within seconds. For some it could take half a minute, and until then they were heard by way of others
- **Whoever has lost the device they began with** is still in the list of people, for all to see

**On the canvas**
- **What you mark, to copy it,** stays marked while others go on, in every tool and in the panel. In the bar, such as with a message that says what went wrong, it could hardly be marked at all
- **Every tool starts.** On a canvas with many of them, now and then one did not
- **Two people can press Start** in the timer at the same moment, or **Play** in Jam, and it runs. Until now the second press often stopped it again
- **On a computer with a lot to do,** now and then a click into a tool got lost, and the cursor went back to where it had been. It counts now
- **A tool that takes the keyboard** while you are in another window gives it back when you return, always
- **Others see your cursor where it is** once you pause. Until now it stood a few letters before your last one
- **In Notes,** deleting a page no longer gives its title to another one, and **Sure?** is about the page where you pressed it
- **Show everything** shows everything, however far apart it lies
- **`Ctrl+Z`** in a tool with an undo of its own takes back one thing, not two
- **A tool that wants to load something too large** is told so at once. Until now 25 MB of it were loaded first
- **If two people have changed a tool at the same moment,** the version you take keeps the libraries it was tried with

**The desktop program**
- **Loading its page again** after a while no longer ends in “HTTP ERROR 400” now and then, and no tool stays empty for the same reason
- **On Windows,** commands such as `status` have an answer: `.\vici-windows-x64.exe status | more`
- **No canvas grows larger** than what the program can read again when it starts, which is half a gigabyte without its files
- **One model alone in `models.json`** needs no list around it. Until now the program did not start then

## 0.0.8 (2026-12-23)

What you ask for is no longer lost with the page you asked it in, nor what you have begun to write in a tool when a new version of it comes in. A new canvas is there at once. The guard that keeps tools from taking your keyboard, new in 0.0.7, no longer sends anybody back who has only gone somewhere else.

**What you ask for**
- **When the page is closed or loaded again** while a model is at work, your words are in the bar the next time, for the same tool, and the chat says what became of them. Until now they were gone. A phone throws a page out by itself when it needs the room
- **What you had asked for before signing in with ChatGPT** is made when you are back, also when the sign-in takes only a moment
- **A long request** goes to the model whole, up to 100,000 characters. Until now all after the first 4,000 was left out, and nobody said so. A message or a job that is too long says so as well, and stays where you wrote it
- **If the same canvas is open in two tabs,** a request that waited for a model is made once. On one canvas in sixty-four both tabs made it

**When a tool changes while you are in it**
- **What you have begun to write** goes over into the new version, with your cursor and how far you had scrolled. Until now it was gone, also when somebody else had made the change. A version that a model has made waits a few seconds for you to pause
- **If the new version has no field for it,** you see your words and can copy them. What stands in a password field does not go over

**Opening a canvas**
- **New canvas** in the panel takes a fraction of a second. It took seven: the page waited for others to send a canvas that nobody else could have yet
- **On your own computer,** the program there now holds every canvas you begin on its page, and lends it its models. Until now it did that by itself for the first one only
- **In Chrome** the page could stay empty for ten minutes, if you had left it before in the very moment in which it was opening. And should a browser ever take long to open what it keeps, the page tells you

**The keyboard,** now the same in Chrome, Firefox and the engine of Safari
- **While a model builds,** Vici clicks through each new version out of sight, to see whether it works. That could take your keyboard, and what you typed meanwhile went into that copy. Now these clicks leave your keyboard alone, a copy that takes it all the same loses it at once, and `Tab` does not lead into one
- **With a screen reader** you get from one tool to another again. 0.0.7 brought you back every time
- **On phones with the engine of Safari,** a tap on the bar could leave the keyboard in the tool where you had typed before. Drawing and dragging with a finger now also works where the browser tells only the topmost layer about it
- **A field for a key** keeps the keyboard until you leave it yourself, also while you copy the key in another window. A tool could take it meanwhile, and would have been given what you pasted
- **In Firefox** the keyboard goes back to where it was after a question, the finder or the code window
- **After `Ctrl+K`** and a click into another tool, the view follows `Tab` there again, and a question that you have answered gives the keyboard back to that tool, not to the bar

**Tools**
- **A tool that does something whenever a record changes,** such as asking your model, did it once for nothing when it was new, and again when you looked back. Now it hears only of what is different

## 0.0.7 (2026-12-23)

Two readers who had not written it went through all of Vici. One looked for holes, the other for what is slow, confusing or missing. Each thing they found was tried out, and what held up is mended here.

**Do this once:** if you have files from **Save a copy**, delete them and save new ones. Until now such a file held your key to all your canvases. A new one has a key of its own, which opens that canvas alone, and you can end it in the panel.

**Quicker**
- On a canvas with a hundred tools, those in front of you are there after half a second, where it took almost two. The others start behind them, a few at a time
- A long history opens faster: 10,000 changes in 0.4 seconds instead of 0.6, and 30,000 in half a second instead of 1.3, once a browser has seen them. On a slow computer the page no longer stands still for seconds meanwhile
- Typing writes far less into the history

**Before you have a model**
- The bar offers tools that are ready-made, and picks out the one that fits what you type
- What you asked for waits for a model together with the tool it was meant for, and you can call that off
- If a model cannot be reached, the bar says which one, and leads to another
- The first screen shows something from the first moment, on a phone too

**On the canvas**
- **Find something** with the magnifying glass beside the name of the canvas, or `Ctrl+F`: tools, what is in them, and what was said in the chat
- **A second one of the same kind:** another Board, Timer or vote can show the same as the first, or begin empty. If you removed one, what was in it is offered as well
- **Timer,** a clock that everyone sees. In **Decide** you can vote again or ask a new question, and earlier decisions stay below. What is in **Board** and **Decide** can be copied as text. An example on the first board that you give other words is yours, and stays when you clear the examples
- What a tool saves in one go is one change, and one step to undo
- Tools that count something count everybody, also when two people press at the same moment
- Canvases are called after you, such as *Ana's canvas*, and new ones no longer all have the same name

**Together**
- No letter is lost when several people type in tools that save a moment later, or that are drawn anew under your cursor
- Somebody who was away while another person was taken out finds back to the others, also without a machine
- Two quick presses on **Invite someone** make one link, not two

**With the keyboard**
- `Escape` leads to a question that a tool has asked. It is read out, and no key says yes to it by accident
- The view comes along when `Tab` goes to something out of sight. Until now the browser moved the canvas by itself, and whatever was placed afterwards was off by as much

**Agents, lent models, heavy work**
- You see what an agent may do without asking, and can take that back. A job can be ended by whoever gave it, by the owner of the agent or by an admin, and by nobody else
- A lent model answers its owner first, and nobody can fill the line for all. Somebody who only looks cannot use it
- Heavy work for others takes half of your processor at most, in all your canvases together, and none of it goes on for ever
- In the extension, each tool has a Linux folder of its own

**Sealed more tightly**
- What you press and type counts, and nothing that a tool makes up. A yes holds for the code that asked for it, and a tool keeps the libraries it was tried with
- Whoever was taken out, or may only look, stays so in every copy. A signature holds in all of them or in none, whichever browser looks at it
- No record, however oddly it is made, keeps a tool from starting for the others
- A machine without a key sees a new number at each visit, and not who comes
- The desktop program and the sealed machine look more closely at who is asking. If a web server stands in front of yours, [it has to pass that on](docs/machines.md#a-web-server-in-front), which is one line
- [Security](docs/security.md) says anew who can read what, and what nothing protects you from

## 0.0.6 (2026-12-23)

The whole program was read again from beginning to end, twice, once by a reader who had not written any of it. This is what came of it.

**What is yours stays yours**
- A version of a tool that you have for yourself, and code that you have not saved yet, no longer go to a model along with a wish for everyone, nor to the others with its answer
- **Only for me** is remembered with a draft in the code window, and with a request that you use again from the chat
- **Use this**, **Keep this one** and **Give everyone my version** mean the tool and the version you have before you, in full screen too

**Nobody's work is written over**
- Somebody changes a tool while a model is still writing: both changes are put together, or the model begins again with theirs. A tool that was removed meanwhile stays removed
- An agent replaces a tool that one of you has changed only after it has seen all of it as it is now
- Two people save the same line in the code window at the same moment: one of them is asked, and nothing is lost
- **Undo** in the note about a removed tool brings back that tool, whatever you did since

**Nothing gets lost**
- What you typed just before you closed the page or loaded it anew is kept, in the code window and in the chat
- What you give up in one tab, such as a draft, a permission or your own version of a tool, no longer comes back from another
- A canvas that you deleted stays deleted when something else comes along from an old address. One that you made there later is yours here too

**On the canvas**
- **Change** and **···** over a tool can be pressed while a model is writing. Until now most presses came to nothing
- Double-click the name of a tool to rename it, or choose **Rename** under ···
- A click on the corner of a tool no longer counts as resizing it
- The wheel over the chat moves the chat, and not the canvas behind it
- Tools are known by their names in every language, such as Übersicht, タイマー or 购物清单
- When two agents have a question at once, the one you are answering stays until you have answered it
- On older iPhones a card that you hold is picked up, and its text no longer marked
- Somebody who gives their canvas a name while Vici is still connecting keeps the letters they have typed

**The examples on the front page**
- The music and a whiteboard can be on one canvas. Until now each took the other's notes for its own
- They bear with what other tools wrote under the same words, such as an amount in words
- Two fingers on the floor plan move one wall, and not two at once

**The desktop program**
- Two programs never work with one folder at the same time, however they were started
- With a certificate of its own (`--cert`), its window, the line for your other computers and the ChatGPT sign-in work as well
- When one browser cannot be started, the next one is tried
- The page from the web finds it when another program is at its usual place, and a second tab no longer takes the ChatGPT sign-in away from the first

## 0.0.5 (2026-12-23)

**The front page, if your device asks for little motion**
- Canvases that were got ready before you reached them could stay black until you pressed play, such as the race. Now they have drawn themselves by then
- An amount that counts up, and a globe that turns, simply stand there as they are. Before, they could stop halfway, and the amount was wrong

## 0.0.4 (2026-12-22)

**A front page that shows what this is**
- Six canvases at work: a house in plan and in 3D, with the sun and the costs; a racing game from two seats; meteorites on a globe; a trip on two screens; music; and a wind tunnel with its code open
- They are real canvases, so reach into any of them, whenever you like. The people on them are played by the page, and the answers were written beforehand
- Whatever you like there can be yours: it waits for you on your own canvas
- If you have a canvas already, it is at [vici.stackhaus.xyz/tour](https://vici.stackhaus.xyz/tour), and behind **Examples** at the foot of the panel
- Each of them can be paused. If your device asks for little motion, they stand still from the start

**Tools as long as they need to be**
- When a model has written as much as it may at once, it is asked to go on exactly where it stopped, and the parts are put together. Until now that ended with "its answer is not whole"
- DeepSeek may write its full length from the start

**The look of a whole canvas**
- Say it in the bar: "make everything look like a blueprint". Colours, letters and corners change for everyone, and **Plain colours** in the panel puts the first ones back
- Words stay readable whatever colours a model picks, on every screen, by day and by night

**On a phone**
- Swiping past a tool no longer takes it for the one you mean. A tap does

**Smaller things**
- If your device asks for little motion, the bar becomes small again when you have cleared what you wrote

## 0.0.3 (2026-12-22)

**Vicus is now called Vici**
- It lives at [vici.stackhaus.xyz](https://vici.stackhaus.xyz). Every old address and every link you have sent still works, and leads there
- Your canvases come along by themselves, with their files, your name, your models and the look you chose. What you had at the old address stays there too
- The desktop program goes on with the folder it has, and takes the place of an installed Vicus
- The files to download begin with `vici-`. The extension goes into the folder where the old one is, as with every newer version

**On a phone**
- The chat opens at its end, and its end stays in sight when the bar beneath it grows

**Smaller things**
- A link that is pasted into a tab where a canvas is already open leads to its own canvas, and so does the way back
- A copy that you load on another device under another key is yours there too
- A model on your computer is found while that computer is busy, too
- Two people in different homes find each other even if one came in while the other was away, or closed the page the moment after coming in

## 0.0.2 (2026-12-22)

**A chat for the whole canvas**
- Everything that anybody has asked for, the answers, the tools that came of it, and what you write to each other
- It is a window: move it, pull it to any size, or fold it into a small box that says only what is new
- The model knows what was said before, so "the same for breakfast" is enough
- What you asked for only for yourself is shown to you alone
- Tools can show it in their own way, from the first day on, with `space.chat`

**A tool as large as the screen**
- One tap on a phone, one press on a computer, and a tool has the whole screen; one more, and it is back in its place
- A game, a drawing or a board becomes as large as it can be while all of it is still to be seen, and goes on running
- It is how one person looks at it: nothing changes for the others
- The browser's own way back, and `Escape`, lead out of it

**Smaller things**
- While you write in the bar, its own *Change* button is out of the way
- The panel ends above the bar instead of covering the beginning of what you write
- A new tool comes to stand in the free part of the canvas, beside the chat
- When the network changes while the page is loading, as on a phone that leaves the Wi-Fi, the page goes on by itself instead of staying empty
- Opening a newer desktop program takes the place of the older one that is still running
- A model in Dext that reaches for a program instead of answering is asked once more

## 0.0.1 (2026-12-22)

The first version for everybody to try.

**The canvas**
- Say what you want in the bar, and a model makes it. Click a tool and say what should be different, and it changes while you use it
- A version of a tool only for you, or for everyone
- The code behind every tool, in a window that runs what you write as you write it, marks the line where something is wrong, and keeps what you have not saved
- Nine ready-made tools: Board, Whiteboard, Notes, Files, Decide, Jam, Duel, Deep zoom and Studio
- The whole history: undo, look back, bring back, and erase for good

**Together**
- A link lets somebody in, in any browser, with nothing to install
- Members, guests, people who only look, admins, and your own other devices
- Live pointers, and text that several people type at once
- Two homes find each other without a server of ours

**Your own machines**
- One-file programs for Windows, Mac and Linux
- A Chrome extension with a small Linux inside
- A sealed machine of about 600 KB that keeps canvases without being able to read them
- A canvas from the web page joins the program on the same computer with two presses

**Models**
- Your ChatGPT plan, a key from any of thirteen providers, or a model on your own computer
- Lend yours to somebody in the canvas, or borrow theirs
- Agents that go on when every laptop is closed
- Heavy work that is shared among computers

**Good to know**
- The programs are not signed yet, so Windows and macOS warn about them. The Mac programs have not been run on a Mac
- No outside expert has checked the cryptography
