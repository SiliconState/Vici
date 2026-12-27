# Models

Vici needs a model to make and change tools. It needs none to use them, so people you invite can do without.

It has no model of its own and prefers none. Click the name of the canvas at the top left and look under **Model**.

| | What you need | Where it works |
| :--- | :--- | :--- |
| **Your ChatGPT plan** | ChatGPT Plus or Pro | the desktop program, the Chrome extension, and a web page while your desktop program runs |
| **OpenRouter** | an account there; it has free models | everywhere |
| **A key** | from Anthropic, Cerebras, DeepSeek, Fireworks, Google Gemini, Groq, Hugging Face, Mistral, Moonshot, OpenAI, OpenRouter, Together or xAI | everywhere |
| **One on your own computer** | Ollama, LM Studio, llama.cpp, vLLM or Jan | the desktop program finds it by itself; a web page asks before it looks, and in Safari it may not look at all |
| **Any other** | an address that speaks the common chat format, or a program that reads a question and prints an answer | everywhere, or the desktop program |

A key stays on the device where you typed it, and goes to that provider only.

**DeepSeek:** choose **Use a key** once. When the key lists both models, press **Flash** or **Pro** on the same line to switch. This also works with a key you already saved. Each model remembers its own effort. Switching doesn’t add the other model to automatic fallbacks or lend it to anyone.

**Which one is used?** Automatic selection prefers a nearby model. A larger one on another machine can come before a very small one here. Once a model on this device has been tried, a failed request is not retried elsewhere. If you select a particular model, Vici waits for that route instead of quietly using another one.

For a firm limit, tick **Only models on this device**. This rules out providers, other computers and borrowed models for requests from this browser, including tool prompts and repairs. Waiting requests can start as soon as a permitted model is ready. Check the destination in the bar. A local server can itself forward requests; use one you trust. This setting does not turn off discovery, canvas sharing, agents or a tool's website access.

**If it cannot be reached,** the bar says so and offers you another one. Your words are in it again.

**How large should a local model be?** One of 35 billion parameters makes a tool in about half a minute on a good graphics card. One of 0.6 billion took four minutes and made nothing useful.

**What if a tool is too long for it?** Every model may write only so much at once, and a game can be longer than that. Vici then asks it to go on exactly where it stopped, and puts the parts together.

## What a model gets to see

Press the eye beside what you are writing. At the end of the chat you then see who it goes to and what goes along, word for word if you unfold it, and it follows while you write. Afterwards the same stands over the answer, with [all that came of it](using.md#the-chat). Your words and tool code can go along with record shapes, sample values, names and recent chat. A question without a named tool can include samples from across the canvas. Samples are not a whole catalog: use a tool that counts records for an exact answer. A repair can include more code and error details. The canvas can still change before you send.

- **What you write to everyone** in the chat is part of that. What is meant for one person, with `@` and a name, is not.
- **What you asked for *only for yourself*** goes along only with more requests of that kind, so it cannot end up in a tool that everyone sees.

Move the **Effort** slider under **Model** to set how much thinking to request. You can also use the arrow keys. With a direct DeepSeek key, the steps are **Auto**, **Off**, **Low**, **High** and **Max**. The extension’s engine may offer more steps. **Auto** leaves it up to the model or the machine’s configured default. Higher effort can take longer and cost more. The choice stays with that model in this browser. The eye shows the requested level before you send; afterwards it’s under **Saw** in your chat. This is a request, not a measure of how much work the model did. Some servers ignore levels or reject them. If that happens, choose **Auto**. Models with no known effort control, such as ordinary shell commands, don’t show a slider.

**How much of a large canvas it reads** is worked out for you. A small canvas goes along whole wherever it fits. On a large one, Vici asks how much your model can take: llama.cpp, for one, says how much it was started with, and then that room is used. Under **Model** you can change this for each model that can take more than the usual amount: untick **Read more of a large canvas, even if it takes longer** for quicker answers, or tick it for one in Ollama, which then needs more memory. The tool you are changing goes along in any case, as long as the model can take it.

**Leave out what is in the records, the chat and who is here** keeps people, chat and sample values out of the context for making tools. Field names, types, counts, tool names, code and what you type can still contain private information. A tool that asks a model directly writes its own prompt. **Only for me** controls who sees your version of a tool, not where the model runs or who sees the shared records.

Model choices and privacy settings apply across tabs in the same browser profile. Changing them cannot take back a request already sent. Vici checks again before handing off a request, continuing a long answer on a direct server or asking for a repair. If you tick that while a tool is being made, a continuation or repair that would reuse the old context stops. Check your words and ask again.

## Your ChatGPT plan

Press **Continue with ChatGPT** and sign in at OpenAI. What you make then counts towards your plan.

OpenAI allows this for programs on people's own computers, and not for web pages. In the desktop program and in the extension it is one press. On a web page such as vici.stackhaus.xyz, the desktop program does it for you:

1. Open [the desktop program](https://vici.stackhaus.xyz/get) on the same computer.
2. On the web page, press **Continue with ChatGPT**, then **Connect this computer**.
3. The program asks whether the page may use this computer. Press **Allow**, and you go on to OpenAI.

Chrome may ask as well whether the page may reach this computer. That is the same question, so allow it. You do all this once.

The plan answers you alone. It is never lent to others, and an agent uses it only if you choose it for that agent, and then only for jobs from you.

## Borrowing one

If you have no model, the bar offers to ask somebody in the canvas who has. They agree with one press, and can end it at any time.

To lend yours to everyone in a canvas, open the panel on the machine that has it and choose so under **Machines**. Your own questions always come first, and nobody else can have more than eight waiting. Whoever only looks cannot use it. The terms of some paid models forbid lending. That is between you and them.

Lending from the browser lasts only until that tab closes or reloads. Switching it off also stops lending that kind of model in other tabs of this browser on the same canvas at the same address. It stops queued and running work for others, but cannot take back anything already sent. Desktop settings are separate.

## A model that Vici does not know

Write a file `models.json` into the folder where the desktop program keeps its things (`~/.vici`):

```json
[
  { "name": "Ours", "base": "https://models.example.com/v1", "key": "…", "model": "large" },
  { "name": "Mine", "command": ["my-model", "--quiet"] }
]
```

A command reads the question from its input and prints the answer. `vici --help` says how to describe one that prints JSON, or one that can also use tools.
