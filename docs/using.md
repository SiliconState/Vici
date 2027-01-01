# Using it

- [Making and changing tools](#making-and-changing-tools)
- [Finding something](#finding-something)
- [As large as the screen](#as-large-as-the-screen)
- [The chat](#the-chat)
- [Only for you](#only-for-you)
- [The code behind a tool](#the-code-behind-a-tool)
- [Going back](#going-back)
- [People](#people)
- [Files](#files)
- [Microphone, camera and screen](#microphone-camera-and-screen)
- [Agents](#agents)
- [Heavy work](#heavy-work)
- [The panel, the look and the keyboard](#the-panel-the-look-and-the-keyboard)

## Making and changing tools

**Make one:** type what you want into the bar. **Change one:** click it and say what should be different. If you click nothing, the model works out from your words which tool you mean. **Rename one:** double-click its name, or choose **··· → Organize → Rename**. **Organize** is also where you copy, combine or remove tools.

**Several things at once:** just say them. “A timer, a packing list, and give every card a due date” is one request, and the model shares it out: each part is done at the same time as the others. In the chat they stand under your request, each with how far it is. You can stop one and leave the rest, and if one fails, the others are not held up. Up to five are done at once. A model on your computer may be set to do fewer, and then the others wait their turn. You can also send the next request while the last one is still being worked on, as always.

**Change your mind mid-request?** Press **Steer** in the bar, or find the request in **Chat**. When several are running, choose **Steer** beside the right one, even if it’s part of a larger request. In a tool’s Large view, look under **···**. Type a direction like “Only show weekday trains” and press **Update**. You can do this again. Each update adds to the earlier directions for that request, with the same tool and audience. It restarts that part, not the others. Your provider may charge for both attempts.

Steering drafts are separate from one another and from **Write to everyone**. They stay in the open tab until you send, cancel or reload. If the request finishes while you type, **Follow up** opens your words for review; it doesn’t send them. Even if the finished request leaves Chat, your unsent direction stays at the bottom. Under **Saw** you can check what went to the model on each attempt. Steering is for your own Make requests, not agent jobs or requests made by custom tools.

You can go on using everything while a tool is being made. If the new version fails, the one that works stays, and what went wrong goes back to the model so that it can mend it.

**If you refresh the same tab**, Vici tries to pick up the same answer. It doesn’t send your request again to recover it. If a customized bar needed a tool permission, the request comes back as a draft instead. Recovery works while the browser’s background worker, the extension’s engine or a connected machine still has the turn. On the web and on a connected machine, come back within a minute. A tab’s receipt expires after 30 minutes. To cancel, use **Stop**, not refresh.

Closing the browser, an older machine, a lost connection or changes to the request’s context can prevent recovery. A direct call from a page without a supporting worker cannot be picked up. If Vici cannot continue, look for your words in the bar or in **Chat**. Check before trying again: the provider may already have counted the request.

**If somebody else changes the same tool meanwhile,** Vici tries to merge separate edits. Where they overlap, the model may be asked to try again with the new version. Vici rejects an unchanged conflicting reply and checks for exact reversals. It cannot tell whether a rewrite keeps the meaning of every change. Check **Versions** and your examples. Where two tools have the same name, select the one to edit first.

**If you are in a tool when its new version comes in,** you go on in the new one: what you have begun to write, chosen or ticked goes over, with your cursor and how far you had scrolled. A version that a model has made waits a few seconds for you to pause. If the new one has no field for your words, Vici shows them to you, so that you can copy them. If you undo the change within ten minutes, they are in their field again. What stands in a password field does not go over: the new version may be by somebody else.

Tools share what is in the canvas. Ask for a calendar beside the board and it can show the same tasks, and when you move a task in one it moves in the other.

**Ready-made tools** are behind the name of the canvas at the top left: Board, Whiteboard, Notes, Files, Decide, Timer, Jam, Duel, Deep zoom and Studio. They are ordinary tools, so you can change them like any other. As long as you have no model, the bar offers them as well, and picks out the one that fits what you type.

**A second one of the same kind?** For starters with separate lists, **Show the same** makes another view: editing or removing a card in one Board changes it in both. **Begin empty** gives it its own cards on the same canvas, not private data. **Make a copy** copies saved code for everyone. It offers a separate list only for unmodified starters that support one. Files and custom tools keep their record references. **Combine with…** asks for one new tool without replacing the originals; it can still work on their records.

### Tool permissions

By default, a custom tool asks before it can use your model, contact a website or change other tools. **Allow once** covers one request (or one live subscription). **Allow** remembers your decision for that version. **Not now** pauses the question until you interact with the tool again or reload. To revoke an approval or reconsider a block, open **··· → Permissions** on the tool.

**Tool permissions → Auto-approve my tools** is off by default. Turn it on only if you trust the tools saved here, including future edits made by a model. They can send data to websites, spend money on models, post as you and start jobs, even in response to changes from other people. This setting applies only to this canvas and browser identity at this address. It does not override blocks, approve other authors’ tools, or grant access to live inputs, recognized local-network addresses or direct desktop site requests. [Read the limits first](security.md#what-a-tool-can-do).

When several tools ask at once, answer each one separately. **Permissions** also shows what was auto-approved while that tool has been running. **Block** stops it asking for that action again, even with auto-approval on.

Turn it off in the same panel to stop automatic approvals, including queued actions. Earlier explicit approvals still stand. Nothing can take back data already sent.

### If a tool cannot read a site

Check the address and your connection first. A site may open in a tab but not let another page read it. Browsers call this rule **CORS** and often report the same error as a lost connection. The Chrome extension can ask for site access separately and retry a plain read. If a send fails, check whether the site received it before sending again.

In your own **Vici Desktop** window, tools can contact public sites directly from your computer. Nothing extra to install. Look for **using Vici Desktop?** on the permission card. Choose **Allow once** to try it, or **Allow** for this version of the tool. Reading and sending are separate. To change your mind, open the tool’s **··· → Permissions** and look for **Desktop**. A browser approval doesn’t grant desktop access, but a browser block stops both. **Reconsider** on that block can reactivate a saved desktop approval.

If the error mentions **browser access (CORS)** for an ordinary public HTTPS address, the request used the browser. It doesn’t mean you denied access. Check the version at the bottom of the canvas menu: Desktop 0.0.12 and earlier only support browser reads. [Open the newer program](machines.md#the-desktop-program) and reload the canvas in its local window. A site returning **HTTP 429** is asking you to slow down, not asking for a new permission.

Use the final HTTPS address. Desktop won’t follow redirects, use browser logins or repeat a failed send. A site may still require sign-in or limit requests. Local devices and custom ports still use the browser. Connecting the web page to your desktop for models doesn’t give web tools desktop network access.

After a failed public HTTPS read, try **Options** in the notice or **··· → Permissions** while the tool is still running. If several reads failed, expand the address with the right filters. This list shows the full queries, so check it before sharing your screen.

- **Ask for a change** starts a draft. For example, ask to keep the last successful result with its date, show a Retry button and let you load a file. Check the draft before sending it.
- **Use a file once** supplies a saved response (up to 25 MB) on the next identical read in this tab. Retry in the tool. Choose **Forget file** before picking a different file. This doesn’t attach the file to the canvas, but the tool can read and share all of it.
- **Use a compatible HTTPS source** if you know another address that returns the same format. In a browser, it must allow cross-origin reads. For example, a timetable mirror must understand the same station and date filters. Enter the address without a query. Every query for that exact path will go to the new site instead, so use only trusted sites and never include secrets. Retry in the tool. Choose **Remove source** to go back.

This choice stays in this browser for that tool version. A source marked **another version** doesn’t apply to the tool you’re running. Both sites need permission. It applies only to plain GET reads without headers or a body. It won’t change a write, follow a redirect from the alternate site or override addresses pinned in Examples. Other browsers and older versions still ask the original site.

## Checking a change

A request from a link waits for you to check and submit. If you already have a different draft, the new request opens separately. A request may have up to 100,000 characters; browsers and messaging apps can have shorter limits for links. If anything is missing, paste the original text instead.

A generated tool is tried before you get it: does it start, draw something and keep showing what it showed? Vici checks tagged rows by ID, not just similar text. A missing row in a view does not mean the data was deleted. **Tools tried separately** does not mean they work together. **No tool made** means the model gave none.

To check two tools, choose **··· → Code & checks → Check a connection** on the one with the button. Pick the reader, name the button and enter a new line it should show. **Try on copies** compares the reader before and after applying ordinary record writes to a snapshot. It rejects a line already there, startup writes, removals and file operations. It isn't a saved rule or a test of live services or synchronization.

For a tool that has to stay right, choose **··· → Code & checks → Examples**. There you say what it must still do, whatever is changed in it: what to type into its first field, which button to press, and what it must show then. You can also say how many records it writes, with none for something that is wrong. Leave the input blank to press a button without editing a field, or explicitly choose to clear it. **Match a whole line of output** distinguishes “Bay 4” from “Bay 4-WRONG”; otherwise the text only has to appear somewhere. Not sure what to expect? **Try on a copy** fills in the last nonempty line and the number of records written if you left those fields blank. Check them, change them if needed, then press **Keep this example** and **Try them now**. Examples stay in this browser unless you choose to include them in a [Blueprint](#passing-on-one-tool). They aren’t sent to the model.

If you change the examples before saving, the change is tried again. Switching **Only for me** on or off while saving a hand edit cancels the pending save. Press **Save** again for the new audience.

Each replay starts from a separate copy of the same records. It checks the result after a quarter of a second. It can use the exact libraries saved with the tool, but cannot fetch missing ones, run jobs, contact live services, download anything or read existing file bytes. If the tool reads a page on the web, you say what that page answers, and nobody is asked. **From then on the tool may reach only the addresses in its examples, on this device.** Never put a secret there. Remove an example to drop its restriction.

With examples saved here, a model change or a save in the code editor must pass them and get your approval. You see what came out before and after, and press **Take the change** or **Leave it as it was**. That speaks only for those examples. This is not a rule on other people's devices, other ways to change versions or the contents of a live website. Going back to another tool version does not roll back record edits.

## Reviewing records

**This canvas → Import table** lets members and admins choose a UTF-8 CSV with headings or a JSON array of objects. The preview stays in this browser. Check every row, the record kind and the source label (initially the filename). **Add for everyone** creates new records with fresh IDs and a `sourceFile` label, not an attachment. Tools can read them immediately. Importing twice adds two sets; Undo takes back one import.

Use up to 1 MB, 1,000 rows and 100 fields per row. CSV cells are text. JSON values can also be numbers or true/false. Put long numbers such as ticket numbers in quotes to preserve every digit. Use distinct headings and leave out `id`, `sourceFile` and names starting with `$`. A column saying “Verified” doesn’t count as a review.

In the panel under **This canvas**, open **Review records**. Choose a kind if there’s more than one, then open a record to see its fields. Members and admins can mark it **Verified** or **Flagged** with a shared note. You can look at another record and come back to finish your note. Closing **Review records** discards unsent notes.

You can also open **··· → Code & checks → Review records** on a tool. Vici looks for record names in the code to narrow the list and suggest other tools that use them. It can miss names assembled at runtime. **Ask about this** opens a separate request for that tool with the record ID, not the text on your screen. Use the eye to check what the model will see, including any samples. Nothing is sent until you submit.

A review is separate from any status field a tool writes. The review covers every field, so changing even one means reviewing it again. If two people decide offline, you see both decisions and notes after they reconnect. Resolve conflicting field values, then decide again. Refresh to see new changes.

**My note** is separate from the shared decision. Press **Save here** to keep it in this browser profile, or save it empty to remove it. It isn’t encrypted on this device. It doesn’t go into shared history, backups, exports or model requests. It can be lost if you clear the browser’s data or move to another site.

**Save printable page** saves a single verified record as a static HTML file. Open it offline to read or print it. It contains the fields on display, not a running tool, attached files, browser notes or an invitation. Anyone with the file can read it.

Go back to **Records** for the count eligible for export. Refresh if rows were added, removed or renamed. **Save as a table** looks at the records once more. It leaves out unreviewed, changed, flagged and conflicting rows. A tool's own export does not do this automatically. Cells that could start spreadsheet formulas are prefixed with a single quote.

## Finding something

Press the magnifying glass beside the name of the canvas, or `Ctrl+F`, and type. It searches tool names, records and chat. Under **Records**, an exact ID or a number that matches a whole field comes before partial matches. You can still find records after removing the last tool that showed them. Press a result or choose it with the arrow keys and `Enter`. Vici prefers a tool that can show that record. If no tool reveals it, you can inspect the saved fields and, for ordinary records, open **Review this record**.

To ask a model about a specific record, include its exact ID, for example `booking:seat1000`. Make prioritizes up to eight simple IDs within the sample budget. Long values can be shortened and not every record will fit. Check the preview. Schema-only requests still omit record samples.

## As large as the screen

One tap gives a tool the whole screen, and one more brings it back. On a phone, tap the small box over the tool, at the right. On a computer, press the same sign at the end of its handle.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/large-dark.png">
  <img src="images/large-light.png" alt="A phone, twice. First a small game between other tools, with a ring around the small box at its top right. Then the same game over the whole screen, under a line with its name" width="560">
</picture>

- **It uses the room.** A game, a drawing or a board becomes as large as it can be while you still see all of it. A list gets the whole width of a phone, and larger letters on a computer.
- **It goes on running.** Nothing starts again, neither on the way there nor on the way back.
- **Only you see it like that.** On the canvas it keeps its place and its size, for you and for everybody else.
- **You can change it there too,** with **Change** at the top. The new version takes the place of the old one.

The way back of your phone or your browser leads out of it as well, and so does `Escape`.

## The chat

At the bottom left is a small box, **Chat**. Press it, and you see what everybody here has asked for, what the answer was, and which tools came of it. Press one of those tools to go to it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/chat-dark.png">
  <img src="images/chat-light.png" alt="A canvas with the chat open beside the tools: what two people asked for, the answers, the tools that came of it, and what two people wrote to each other">
</picture>

- **See how it was done.** Over each answer stands which model gave it, and how long that took. Press that line, and you see the way there: what the model was given, what it thought, what it wrote, what went wrong when it was tried, and what it was told then. Each step unfolds. Under **Wrote** you find every change by itself: what was there in red, what stands there now in green, the very words that differ marked, and whether it is about how the tool looks, what is on it or what it does. Under **Saw** is each thing that went along, and at the end all of it word for word. When you come back later, your words, the tools and how many records there were are still there. What was in the records is not: that is kept only where it belongs. While it is still at it, you can watch. **Show thinking** at the top does that for all of them, and stays that way until you press it again. You can also just say “show me how you work”. With an agent's job you see its steps.
- **Only you see how yours was done.** It stays in this browser, for the last 60 requests, and none of it goes to the others. Not every model tells what it thinks; the rest is there with all of them.
- **See it before it goes.** The eye beside what you are writing shows, at the end of the chat, what will be sent and to whom. It follows while you write.
- **Everybody has the same one.** Only you see what you asked for *only for yourself*, and what came to nothing.
- **The model usually sees recent conversation** (unless you chose to leave that out), so "the same for breakfast" or "no, the other way round" is enough.
- **Write to each other.** The line at the bottom of the chat goes to everyone, and no model answers it. In the bar, begin with `@everyone`, or with `@` and a name if it is meant for one person. The others can read that too.
- **Use again** puts old words back into the bar, for the same tool. **×** takes out what you said, and leaves the tool as it is.
- **Have it your way.** Ask for a history in the bar, or as a tool of its own. It can show all of this too, from the first day on.
- **Fold it away** with the line at its top right. The small box then says who has asked or written something new.

Like the panel, it is a window: drag it by its top, and pull any edge or corner.

## Only for you

Tick **Only for me** in the bar and the change is yours alone. Everyone else keeps their version, and you all go on sharing what is in it. Your tool says **Yours**; press that to give your version to everyone, or to return to theirs. Until then it stays on this device, and nobody else is told what is in it. If you then ask for a change for everyone, it starts from everyone's version, not from yours. If you tick **Only for me** yourself, clearing the tool with × keeps the tick with your draft. If the words come back into the bar because something went wrong, so does the tick.

New libraries for a personal edit stay in your browser. If a copy or shared version needs one of them, you’ll be asked before the library code goes into shared history.

**Give everyone my version** replaces shared code, including edits made while you worked privately. Check the shared version first. Vici asks for confirmation and checks any saved examples. Undo restores the shared code, not the personal version. To keep both, make a copy for everyone instead.

## The code behind a tool

Every tool is one page of HTML. Right-click it, or press ··· above it, and choose **Code & checks → See its code**. For the bar itself, choose **See its code** directly.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="images/code-dark.png">
  <img src="images/code-light.png" alt="A tool, and the window with its code beside it">
</picture>

- **It runs as you write.** A moment after you stop typing, your version is on the canvas, and only you see it. **Save**, or `Ctrl+S`, gives it to everyone.
- **Nothing breaks.** If something is wrong, the line is marked, the reason stands below, and the version that works stays in place.
- **Nothing is lost.** Close the window, or the whole browser, without saving: what you wrote is there again when you come back.
- **Two people at once is fine.** Changes in different places are put together. Only if you both changed the same lines are you asked which to keep.
- **Every earlier version is there too,** with what was changed in it, and one press brings it back.

Drag the window by its top, pull any edge or corner, or double-click the top to fill the screen. What a tool can call is in [Writing tools](tools.md), and the editor suggests it as you type.

## Going back

Everything is kept: every tool, every version of it, and everything in it.

- **Undo** with `Ctrl+Z`, redo with `Ctrl+Shift+Z` or `Ctrl+Y`. It takes back your own last change, not somebody else's. What a tool writes in one go counts as one change, however much it is.
- **Look back** at the whole canvas as it was at any moment: open the panel and move through its history. **Tools and theme only** leaves your records alone. **Bring all of it back** can remove newer records and files. Check the counts before confirming. If more edits arrive, check the restore again. As long as you look, nothing you do in a tool changes the canvas of today, and what you had begun to write waits until you are back. On a phone the panel makes room for what you look at.
- **Erase for good** when something must not stay in the history, such as a password that ended up in a note. The copies of everyone else erase it too, as soon as they hear of it.

## People

**Invite** lets you choose a role. Nothing is created until you press **Create link**. You start at read-only. Even that gives access to **all records, files and history**. Check for older, stronger links: changing the selection does not end them.

For one attachment, press **Send a file** in the panel. Download it, check the contents and send it separately. This does not create a canvas link. Do not send a backup instead.

For the whole canvas:

| A link for | They can |
| :--- | :--- |
| a member | do everything: use, make and change tools, and invite others |
| a guest | use the tools, and change them for themselves |
| someone who only looks | look |
| another device of yours | everything, as you |

The same place shows who is in. There you can end a link, take somebody out, or make them an admin. Until a link is ended, whoever has it can come in.

**Open on phone** uses the same invitation choices. The address at the top of your browser is not an invitation. It holds no key and opens the canvas only in a browser that has it already.

**Your name** is what the others see. Press it in the panel to change it, on whichever of your devices you like: all of them go by the name you chose last, and what you have made stays yours.

**A lost device** can be taken out by an admin, also the one you began with. You stay who you were on the others, and the lost one sees nothing new from then on.

**From another place.** Check **It works in other places too** before copying. If selected, copying enables discovery through meeting servers, usually public WebTorrent trackers. They see network addresses and a shared identifier, not the canvas contents. If your networks prevent a direct connection, try a [shared machine or your own TURN relay](machines.md#reaching-it-from-elsewhere).

**When there is no direct way.** Some office and phone networks allow none. Then one computer that both of you can reach is enough, a third person's or [a machine that stays on](machines.md#a-machine-that-stays-on). Vici passes things on by itself, and says so when nobody can.

**Copies.** **Save a copy** prepares a backup with the history and a key. It collects available attachments, smaller ones first, up to 250 million encoded characters. If files are missing you can cancel or download a partial copy. New backups record which files were included and why others were omitted. Check that the download finished. **Load a copy** checks the file parts against the records before opening, warns about partial copies and rejects damaged parts. Keeping a canvas on a machine is not the same as having a complete backup. Treat that file like the canvas itself: whoever has it can do there what you can. The key opens this one canvas only. Press your own name in the panel to see since when there are copies, and to end them. Nobody comes in with an ended one any more, but what is in the file stays readable.

If you have copies from before version 0.0.7, delete them and save new ones. [Those hold more](security.md#who-can-read-what).

## Files

Drop them on the canvas, up to 2 GB each. Pictures, sound and video show themselves, and tools can read whatever is there. Files travel between your computers like everything else.

Under **This canvas → Send a file**, use **Make with this** to start a request that names one file by ID. You can change the words or cancel. It does not attach the file bytes to the request.

## Passing on one tool

A **Blueprint** is a JSON file for one saved tool. It’s not an invitation or a backup. It carries no permissions. You can pass it between canvases offline.

1. Choose **··· → Versions**, expand **Send or review a tool file**, then choose **Send a tool file**. Read the code for private words, addresses or data. Check you have the right to share each library and tick it to include its exact saved copy. If one is missing, save the tool with its libraries first. The file must fit in 4 MB.
2. Optionally select individual Examples. Ones with recorded web pages aren’t offered. Under **Include sample records** you can write up to 20 made-up rows, for instance `[{"id":"task:1","title":"Walk","done":false}]`. Real records aren’t collected. Anyone who gets the file can read everything you include.
3. To update an earlier copy on another canvas, select the version the other person started from. Their shared code and saved library versions must still match it. For a personal **Only for me** proposal, Vici uses the shared revision you started from. **Download tool** saves the file without changing the shared tool.

**To receive it**, choose **Ready-made tools → Review a tool file** for a new tool, or open **··· → Versions → Send or review a tool file** on the tool to replace and choose **Review a tool file**. Read the code, changes and libraries. Opening the file doesn’t run it. **Try on a copy** starts with no records. You can instead name one ordinary record by ID or choose the supplied samples. The tool’s writes stay on that copy. Included Examples run there too. Neither sample rows nor supplied Examples become part of your canvas.

Only members and admins can accept it. Turn off auto-approval. For a replacement, check any saved local Examples separately on copies of your records. If the starting version doesn’t match or you have personal edits, don’t overwrite it. A separate tool can still use the same records.

Press **Trust and save** only for code you trust. The file doesn’t prove who sent it, and passing a check doesn’t make code safe. A saved tool runs for everyone and can read and change shared records. Restoring an older version doesn’t undo those changes.

### Open on phone

Choose **··· → Open on phone** on the tool. If the phone already has the canvas in the same browser at the same site, use **Copy shortcut**. The shortcut grants no access. A localhost address works only on this computer. The desktop app uses the invitation site when available, so the phone needs to have joined there.

For a new phone, choose **My phone** only for a device you control: whoever opens that link acts as you. Otherwise choose **Someone else’s phone**, which starts at read-only. Check the role before you press **Create link**. Even read-only invites the person into the **whole canvas**, including files and history. Send the link privately, keep a device with the canvas online while they join, and end the link under **People** when done. If you can’t invite people, ask a member.

The phone opens the tool Large after joining unless you’ve already started something else. Go back to see the canvas. If the tool is still starting, choose **Show it** when it’s ready. If it’s missing, you get the canvas instead. Personal edits stay in the browser where you made them. To share only the tool without canvas access, send a Blueprint instead.

## Microphone, camera and screen

Press the button in the tool that starts listening or recording. The canvas names the tool and the input. Choose **Not now** or **Allow once**. Your browser may ask too. For screen sharing, choose a tab, window or screen in the browser and decide whether to include its sound, if offered.

Only allow a tool you trust. The canvas does not save or share the stream, but the tool can record it or put it on the shared canvas. **Stop** on the live notice turns off the input. It cannot take back a recording. Closing or replacing the tool, looking back or leaving the canvas ends access too. Reloading never restarts it.

The desktop window uses your browser’s microphone, not a separate device setting in Vici. If it refuses, check the site’s microphone permission in the desktop window’s browser profile. A regular tab at the same address may use a different profile with different permissions. Allow the **browser** in system privacy settings too. If it still won’t start, check the selected input in the browser and in system sound settings. A failed start doesn’t necessarily mean another program is using the mic.

Dictation depends on browser support. The browser may send audio to its speech service. For system voice typing instead, focus a text field and use your system’s dictation shortcut (Windows key + H on Windows).

On the web, open the canvas in its own tab over HTTPS or on localhost. On a managed site, the administrator may need to [allow capture on the canvas page](tools.md#live-input).

## Agents

An agent does a job on its own, on a machine that stays on, and carries on when every laptop is closed. Refreshing the page brings back the same job, its questions and **Stop**. You don’t need to ask again. Look under **Agents & jobs** for its steps and result. If several agents ask at once, each has its own question. You can answer them in either order without losing what you’ve typed in another. One answer never approves another step.

Add one in the panel, on a machine that lends a model. Then type `@`, its name and the job into the bar:

> @Scout collect the opening hours of these six museums and put them on the board

You see every step it takes. It can read the canvas, write into it and make tools. If one of you has changed a tool, it looks at that tool as it is now before it replaces it. Before it reaches any website it asks you: allow it once, or always for this site. Where you set the agent up, you see what it may do without asking, and can take that back.

A job can be ended by whoever gave it, by the owner of the agent, and by an admin.

## Heavy work

A tool with a lot to work out can share that among computers. Your own devices take part by themselves, and somebody else's after they have said yes. Two ready-made tools show it: **Deep zoom**, and **Studio**, where you build a 3D scene together and every computer helps to photograph it.

When you offer help to other people from a browser, only this tab helps, until you close or reload it. Switching help off stops it for this canvas in other tabs of the same browser at this address too. You see when your computer helps, and can stop it at any time. For others it gives at most half of its processor, in all your canvases together.

## The panel, the look and the keyboard

Click the canvas name at the top left to open settings. **Switch**, **Open one** and **Invite someone** are at the top. Each heading shows a summary. Click it to open or close that section. **Undo** and **Redo** work even with **Look back** closed.

On a computer, drag the panel by its top or resize it by an edge. The button beside **Close** switches between one and two columns.

**Light or dark** follows your device, or what you choose under **Look**. You can also say in the bar how it should look, *make everything look like a blueprint*, and the whole canvas follows, for everyone. **Plain colours**, under **Look**, puts the first ones back.

| Key | |
| :--- | :--- |
| `Ctrl+K` | go to the bar |
| `Ctrl+F` | find something on this canvas. In the code window it looks through the code |
| `Ctrl+Z` | take back your last change |
| `Ctrl+Shift+Z` | and bring it back again |
| `Escape` | close what was opened last, leave a tool that has the whole screen, or fold the chat away while you are in it |
| hold `Escape` | open the panel, whatever is in the way |
| `Tab` | go on to the next thing. The view comes along, also to a tool that was out of sight |

**With the keyboard alone:** when a tool asks for something, `Escape` takes you to the question and once more says no. In the code window `Tab` indents, so press `Escape` first to leave the text.

**With a screen reader** you can go from any field to any other, also into another tool. If you move on within a second of typing you may be brought back once. The next time you get there.

**On a phone** the tools stand one under another, and a swipe scrolls through them. Tap one to say what should change about it. The small box over each one gives it [the whole screen](#as-large-as-the-screen).
