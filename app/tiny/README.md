# The sealed machine

One program of about 600 KB that keeps canvases, and the files in them, on a small device: a Raspberry Pi, a router, an old phone, the cheapest cloud server. It has no key, so it cannot read what it keeps.

It does three things. It saves changes, it passes messages between the people who are there, and it serves the canvas to browsers. It lends no models and runs no agents: that takes [the desktop program](../../docs/machines.md#the-desktop-program).

## Use it

Take the file for your device from the [latest release](https://github.com/SiliconState/Vici/releases/latest).

| Device | File |
| :--- | :--- |
| A PC or a cloud server | `holder-linux-x64` |
| A Raspberry Pi with a 64-bit system | `holder-linux-arm64` |
| An older one | `holder-linux-armv7` |

```sh
chmod +x holder-linux-arm64
./holder-linux-arm64 --port 4747 --dir spaces
```

In your canvas, open the panel with the name at the top left. Under **Machines** choose **Add a machine** and type its address, such as `http://192.168.1.20:4747`.

| Option | What it does |
| :--- | :--- |
| `--port N` | where to listen (4747) |
| `--dir FOLDER` | where it keeps things |
| `--web FOLDER` | serve the canvas too, from a copy of `dist/web` |
| `--name TEXT` | what it is called |
| `--only ADDRESS,…` | keep only these canvases |
| `--open` | let anyone on the internet keep canvases here |
| `--most BYTES` | the most that one canvas may take |
| `--files BYTES` | the most that its files may take: 50 GB if you say nothing. Half a gigabyte of the disk always stays free |

Without `--open` or `--only`, somebody on the same network may start a canvas on it, from Vici itself and from no other web page. People from the internet may only use those it has. If a web server or a tunnel stands in front of it, that has to [pass on who asks](../../docs/machines.md#a-web-server-in-front).

## Build it

```sh
rustup target add x86_64-unknown-linux-musl aarch64-unknown-linux-musl armv7-unknown-linux-musleabihf
node build.mjs --tiny        # in the folder above: for this computer, as dist/holder
node build.mjs --tiny=all    # for all three kinds of device, each as one file that needs nothing else
```

## What has been measured

With 10,000 changes and 20 people connected it takes 3.7 MB of memory, on a PC. The part of the desktop program that does the same takes 97 MB.

`node test/tiny.mjs` runs the same checks against both, and so do `test/doors.mjs` and `test/files.mjs` with `HOLDER=dist/holder`. The ARM versions pass them in an emulator. They have not been tried on a real Raspberry Pi yet.
