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

**Which one is used?** The nearest that is ready: this computer first, then your other machines, then what others lend you, then the internet. You can choose another at any time.

**If it cannot be reached,** the bar says so and offers you another one. Your words are in it again.

**How large should a local model be?** One of 35 billion parameters makes a tool in about half a minute on a good graphics card. One of 0.6 billion took four minutes and made nothing useful.

**What if a tool is too long for it?** Every model may write only so much at once, and a game can be longer than that. Vici then asks it to go on exactly where it stopped, and puts the parts together.

## What a model gets to see

Your words, the tools and the records they are about, the names of the people in the canvas, and the last few things said in the chat.

- **What you write to everyone** in the chat is part of that. What is meant for one person, with `@` and a name, is not.
- **What you asked for *only for yourself*** goes along only with more requests of that kind, so it cannot end up in a tool that everyone sees.

With a model on your own computer, none of this leaves it.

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

## A model that Vici does not know

Write a file `models.json` into the folder where the desktop program keeps its things (`~/.vici`):

```json
[
  { "name": "Ours", "base": "https://models.example.com/v1", "key": "…", "model": "large" },
  { "name": "Mine", "command": ["my-model", "--quiet"] }
]
```

A command reads the question from its input and prints the answer. `vici --help` says how to describe one that prints JSON, or one that can also use tools.
