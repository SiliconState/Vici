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

### Recover a desktop window

The desktop app uses a separate, persistent profile under `window/` for each supported browser family. When a Windows browser opens a Linux folder in WSL, its profile lives on the Windows drive under `%LOCALAPPDATA%\Vici\window` instead. A fallback tab uses the browser's usual profile. You may need to sign in again when you choose **Continue with ChatGPT**. Browser permissions, drafts, personal versions, tool approvals, model settings and relay credentials do not follow you between profiles or ports.

The local owner page at `localhost` also saves your signing identity and canvas directory in `session.json`, separately from the machine's `home.json`. This is not another backup of your work. A fresh profile must retrieve the history and files from a machine or another copy. Wait for the canvas to be kept and [save a copy](using.md#people) before clearing a profile. Protect the directory [like a password](security.md#who-can-read-what).

- **Upgrading?** To keep your original membership, open the desktop address (normally `http://localhost:4747`) in the browser profile you used before, at the same address and port. Let the canvas open, then reload the new desktop window. Do this before joining as a new person.
- **Different identities?** Neither one is replaced. From the old profile choose **Switch → Add missing canvases to desktop**. Confirm only if you want those memberships and keys saved on disk. Reload the desktop window. Existing directory entries are left alone.
- **Lost the old profile?** Look under **Switch** or on the recovery screen. Compare the dates and change counts if names repeat. **Reopen** keeps your existing membership. A sealed copy alone cannot grant access. If a machine is still loading, the list checks again automatically for a short time.
- **Join as a member** lets you work on that canvas as a new person. It does **not** restore admin rights or ownership of the machine in that canvas. You can use models shared with everyone, but not the previous owner’s private models or ChatGPT plan. Only the owner can change lending; only the owner or an admin can remove the machine. If you still have the original profile, use it first. Otherwise you can start a new canvas on this desktop as its owner; that does not transfer the old canvas or its history.
- **Delete it here** removes the browser copy and, in a connected owner window, its desktop directory entry. It does not erase a machine's copy, another profile or other people's work.

### Install just for your account

Running the download is enough to try it. To register a menu entry without starting Vici on login, run one of these in your downloads folder, **without administrator rights or sudo**:

```powershell
.\vici-windows-x64.exe install --no-login | more
```

```sh
./vici-linux-x64 install --no-login
```

On Windows this uses `%LOCALAPPDATA%\Programs\Vici` and your Start menu. On Linux it uses `~/.local/bin/vici` and your desktop applications menu. Omit `--no-login` for automatic startup (the current user's Run entry on Windows, a systemd user service or desktop autostart on Linux). Use `uninstall` instead of `install --no-login` to undo registration. This keeps your canvases.

### A newer version

Get the new file and open it. A higher version number replaces the one that is still running, with the same options, and your canvases stay where they are. If you have used `install`, do so again with the new file: that replaces the copy in the menu.

**Testing a local build with the same version number?** Opening it while the old program is running just opens another window of the old program. Wait for changes to be saved, close the windows and run `vici stop` before starting the build, or use a separate test data folder and port. Closing the window alone does not stop the program.

### Windows or macOS warns about it

The programs have no certificate yet, so both systems warn before they run one.

- **Windows:** **More info** shows the publisher. Check the download source before opening it. If it is blocked or you cannot verify it, use the web page. Do not disable security settings or run the program as administrator.
- **macOS:** try to open it once, then go to **System Settings → Privacy & Security** and press **Open Anyway**.

Compare the file with `SHA256SUMS.txt` from the same release before opening it. A matching hash checks for damaged or different bytes; it does not authenticate a publisher if both files came from the same compromised source.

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

**Check a machine from two networks.** Use a test canvas with just that machine. Open **Machines → ··· → Check this machine**. The status is for this device only. Use an HTTPS address reachable from both networks. Have both devices join before the test.

1. On Wi-Fi, add a distinctive record and a small file. Wait for saving to finish. Close this canvas on every device, leaving only the machine running.
2. On another network, such as mobile data with Wi-Fi off, open the canvas, check that record and open the file. Change the record. Wait for saving to finish, then close that copy.
3. Reopen the first device and look for the change. If it’s missing, check the machine’s address and status from each side before relying on it. A direct connection while both browsers are open doesn’t test storage on the machine.

**If direct connections fail:** a [sealed machine](#a-sealed-machine) that both people can reach will pass on changes, even when they are online at different times. For live connections you can also use an authenticated TURN server. Vici does not provide one. In a secure browser context, open **Machines → Connection options**. Enter the provider’s address (for example `turns:relay.example.com:5349?transport=tcp`), username and a short-lived password. Do this before inviting or joining. The relay does not replace the meeting server or keep an offline copy.

By default the browser tries direct paths too. **Use only the relay** limits new WebRTC connections to relay candidates. If the credentials expire, renew them or choose **Forget relay**. This setting is for all canvases at this browser address; credentials are stored locally, not encrypted separately, and are not put into invites. Existing connections stay open. It does not route web, model or storage requests through the relay.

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
| `--no-models` | lend no models and disable the local Claude Code option |
| `--no-heavy` | take no part in heavy work |
| `--local` | let nothing but this computer reach it, for a laptop on the road |
| `--open` | let anyone on the internet keep canvases here |
| `--site URL` | where your links lead, if you [put a copy of the page on the web](develop.md#a-copy-of-your-own-on-the-web) |
| `--cert`, `--key` | files for HTTPS of its own |
| `--quiet` | say nothing but errors |

`vici --help` prints them all.
