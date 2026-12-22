# v86's 9p server and filesystem, for Spindle's wasm Linux

`lib/9p.js`, `lib/filesystem.js`, `lib/marshall.js` and `src/browser/filestorage.js` are
v86's (https://github.com/copy/v86, commit cc37f35c43bf14865d74ad76879ecf9410f69eb1, the
same v86 the browser Linux ran), under v86's BSD 2-Clause license
(`LICENSE`). Spindle's `lib/filesystem.js` tracks detached inodes and reuses only
vacant array slots on the runner's unsnapshotted root. Qids are never recycled.
`../ninep.mjs` drives the server over virtio-9p without v86's emulator;
`../../linux-workspace.mjs` manages command workspaces on the share.

The other files under `src/` are Spindle's own stand-ins for the emulator modules those
files import (logging, a hex helper, constants, the PCI virtio device, the CPU and the
bus): just what the four files use.
