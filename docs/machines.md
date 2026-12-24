# Machines

A canvas is kept by the computers of the people in it. A machine is one more of them, and never the owner of the rest: if it breaks, everybody still has everything, and an empty one that takes its place fills up again.

- [The desktop program](#the-desktop-program)
- [Together with the web page](#together-with-the-web-page)
- [A machine that stays on](#a-machine-that-stays-on)
- [A sealed machine](#a-sealed-machine)
- [Reaching it from elsewhere](#reaching-it-from-elsewhere)
- [A web server in front](#a-web-server-in-front)
- [Options](#options)

## The desktop program

One file that needs nothing else. Get it at **[vici.stackhaus.xyz/get](https://vici.stackhaus.xyz/get)**, or from the [latest release](https://github.com/SiliconState/Vici/releases/latest).

| System | How to open it |
| :--- | :--- |
| Windows | Double-click `vici-windows-x64.exe` |
| Mac | Unpack the zip and open **Vici** |
| Linux | `chmod +x vici-linux-x64`, then `./vici-linux-x64` |
| Windows with WSL | The Linux file, in your WSL terminal. The window opens in Windows |

It opens the canvas in a window of its own, made by the Chrome, Edge, Brave or Chromium that is on the computer. Without any of these, it opens as a page in the browser there is. Closing the window leaves the program running, so your canvases stay reachable.

| Command | What it does |
| :--- | :--- |
| `vici install` | puts it in the menu, and starts it when you sign in (`--no-login` leaves that out) |
| `vici status` | says whether it runs, and prints the line that adds it to another canvas |
| `vici stop` | stops it |
| `vici uninstall` | removes the program and keeps your canvases, which are in the folder `.vici` in your home folder |

`vici` stands for whatever the file is called on your computer. On Windows the program has no console of its own. To read what a command answers, send it on: `.\vici-windows-x64.exe status | more`. All it says is also in the file `vici.log`, in the folder with your canvases.

Up to version 0.0.2 it was called Vicus. If you have used that, the new program goes on with the folder `.vicus` and everything in it, also with its log, and `vici install` takes the place of an installed Vicus.

### A newer version

Get the new file and open it. It takes the place of the one that is still running, with the same options, and your canvases stay where they are. If you have used `install`, do so again with the new file: that replaces the copy in the menu.

### Windows or macOS warns about it

The programs have no certificate yet, so both systems warn before they run one.

- **Windows:** choose **More info**, then **Run anyway**. If Smart App Control is on, or a company has rules of its own, there is no such button. Use the web page, the extension, or the Linux file in WSL instead.
- **macOS:** try to open it once, then go to **System Settings → Privacy & Security** and press **Open Anyway**.

You can check that a file is the one published here: compare it with `SHA256SUMS.txt` in the same release.

```sh
sha256sum -c SHA256SUMS.txt --ignore-missing        # Linux
shasum -a 256 vici-macos-arm64.zip                 # Mac
Get-FileHash vici-windows-x64.exe                  # Windows, in PowerShell
```

## Together with the web page

A canvas at vici.stackhaus.xyz can use the program on the same computer: your ChatGPT plan, the models you have there, and a copy of the canvas on your disk.

On the web page, open the panel, choose **Add a machine** under **Machines**, and press **Connect this computer**. The program asks whether the page may, and you press **Allow**. That is all.

**In Safari** this does not work, because Safari lets no page from the web speak to the computer it is on. Bring the canvas over to the program instead: on the web page press **Invite**, choose **another device of yours**, tick **It works in other places too** and copy the link. Paste it in the program's window, under **Open one** in the panel.

**From another computer,** or a phone, you need a line that names the program and lets the canvas in. Open the panel in the program's own window, and under **Machines** press **Use this computer elsewhere**. `vici status` prints the line too, for the account that runs the program and nobody else. Paste it where the web page asks for it, and treat it like a password: it gives full access.

## A machine that stays on

Without one, somebody new can come in only while one of you has the canvas open. With one, the door is always open. A PC at home will do, a small cloud server, or a Raspberry Pi.

Start the desktop program there without a window:

```sh
./vici-linux-x64 --quiet
```

`./vici-linux-x64 status` prints the line that lets a canvas in. In your canvas, open the panel, choose **Add a machine** under **Machines**, and paste it. The machine now keeps a copy, and can lend you its models, run agents and help with heavy work.

That line gives full access, so it is for machines you trust.

## A sealed machine

For a computer that should help but not read: a small box, or somebody else's cloud. It keeps your canvases sealed and passes changes on, and it has no key.

It is a program of about 600 KB with no dependencies, written in Rust. Ten thousand changes and twenty people take 3.7 MB of memory.

```sh
./holder-linux-arm64 --port 4747 --dir spaces       # a Raspberry Pi with a 64-bit system
```

Add it by its address alone, such as `http://192.168.1.20:4747`. More about it, with all its options, is in [`app/tiny`](../app/tiny/README.md).

## Reaching it from elsewhere

In the same house nothing is needed. From other places, there are three ways:

1. **Let them find each other.** A link with **It works in other places too** ticked is usually enough.
2. **A cloud server.** Start it with the address people reach it at: `--url https://canvas.example.com`. Give it a certificate with `--cert` and `--key`, or put [a web server in front](#a-web-server-in-front) that has one.
3. **A tunnel** to a machine at home, such as Cloudflare Tunnel or Tailscale. Again, name its address with `--url`.

## A web server in front

Whoever sits at the machine itself may do more there than somebody on the internet. To a program behind a web server, everybody seems to sit at the machine, unless the server says who asks. Most tunnels do that by themselves. In nginx it is the last line here:

```nginx
location / {
  proxy_pass http://127.0.0.1:4747;
  proxy_http_version 1.1;
  proxy_set_header Upgrade $http_upgrade;
  proxy_set_header Connection "upgrade";
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $remote_addr;
}
```

Always name the address with `--url` as well. The program then goes there itself now and then to see whether who asks is passed on. If not, it says so, and until that is put right it takes nobody for somebody at its own computer.

If you pass a port on under your own account, with `ssh -R` for example, the program cannot tell that from you. Name its address with `--url` then too.

## Options

| Option | What it does |
| :--- | :--- |
| `--port N` | where to listen. Otherwise 4747, or one of the next two if another program was there the first time |
| `--name TEXT` | what the machine is called |
| `--url URL` | an address it can be reached at from elsewhere; may be given more than once |
| `--dir FOLDER` | where it keeps things (`~/.vici`) |
| `--model WHICH` | one more model to lend: a server's address, or `dext` |
| `--lend` | lend its models, and its share of heavy work, to everyone in your canvases. Never a ChatGPT plan |
| `--no-models` | lend no models |
| `--no-heavy` | take no part in heavy work |
| `--local` | let nothing but this computer reach it, for a laptop on the road |
| `--open` | let anyone on the internet keep canvases here |
| `--site URL` | where your links lead, if you [put a copy of the page on the web](develop.md#a-copy-of-your-own-on-the-web) |
| `--cert`, `--key` | files for HTTPS of its own |
| `--quiet` | say nothing but errors |

`vici --help` prints them all.
