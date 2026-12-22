# The small machine

One program of about half a megabyte that keeps sealed copies of canvases, and of the files in them, on a small device: a Raspberry Pi, a router, an old
phone, the cheapest cloud box. It has no key. It cannot read what it keeps, and it lends no models. It does three things: it saves
changes, passes messages between the people who are there, and serves the canvas to browsers.

    node build.mjs --tiny                               # from ../ : builds it for this computer, into dist/holder
    node build.mjs --tiny=all                           # and as one file that needs nothing else, for PCs (x64), 64-bit (arm64) and 32-bit (armv7) devices
    ./holder --port 4747 --dir spaces --web web         # on the device, with a copy of dist/web beside it

Then add it in the canvas by its address alone: round button, Machines, `http://the-device:4747`.

    --only ADDRESS,...   keep only these canvases        --open   let anyone on the internet keep canvases here
    --most BYTES         the most one canvas may take    --name   what it is called
    --files BYTES        the most its files may take (default 50 GB; half a GB of the disk always stays free)

Without `--open` or `--only`, someone on the same network may start a canvas on it, and the internet may only use the ones it has.

A Raspberry Pi with a 64-bit system takes `dist/holder-linux-arm64`, an older one `dist/holder-linux-armv7`. Both pass every check here
in an emulator. They have not been tried on a real Pi yet. Building them needs `rustup target add aarch64-unknown-linux-musl
armv7-unknown-linux-musleabihf x86_64-unknown-linux-musl` once, and no other compiler.

Measured on an x86-64 PC, with 10,000 changes and 20 people connected: 3.7 MB of memory, where the JavaScript holder needs 97 MB.
`node test/tiny.mjs` runs the same checks against both, and so do `test/doors.mjs` and `test/files.mjs` with `HOLDER=dist/holder`. Written by Gemini Neon to our protocol, then read, changed and tested here.
