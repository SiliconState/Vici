# Burgus 0.0.1

A shared canvas that becomes the tools you ask for, on the computers of the people using it. The name is set in one place, `src/name.mjs`.

## Open it

    node build.mjs                                    # half a second
    node dist/home.mjs --window --model dext:local    # your PC holds the canvas and lends the model that Dext calls "local"

It opens in a window of its own, and any browser on this computer can use http://localhost:4747. Without `--model`, it uses Ollama, LM Studio, llama.cpp, vLLM or Jan if one is running. `node dist/home.mjs --help` lists the rest.

**The Chrome extension:** open `chrome://extensions`, switch on Developer mode, choose "Load unpacked", and pick `dist/extension`. It holds Wasm Spindle 0.2.0, so tools can also run Linux, and it uses Wasm Spindle's own keys and sign-ins.

**Someone else:** click `+` at the top, and send the link. It holds the key to the canvas and can't be cancelled yet, so send it only to people you trust.

**A machine that stays on:** run `node dist/home.mjs` there, and paste the line it prints under Machines (the round button). For a small device that should not be able to read anything, see `tiny/README.md`.

## Change it

| Folder | What is in it |
| :--- | :--- |
| `src/core/` | The signed history, keys, links, and connections. No screen, no browser needed |
| `src/canvas/` | The canvas: sealed frames, making and mending tools, settings |
| `src/pieces/` | The first tools: bar, board, people, cursors, background, and the ready-made ones |
| `src/models/` | Finding a model, nearest first |
| `src/home/` | The program for a machine that stays on |
| `src/extension/`, `src/web/` | What only the extension or the web page needs |
| `tiny/` | The small sealed machine, in Rust |
| `vendor/` | Wasm Spindle 0.2.0, copied from its release and never changed here |

    node test/all.mjs          # everything, about 45 seconds; needs Chrome
    node test/all.mjs quick    # without Chrome
    node test/canvas.mjs ice   # one part of one suite

`node build.mjs --tiny` also builds the Rust machine, and its tests are left out when it isn't there. `SHOTS=folder` saves screenshots.
