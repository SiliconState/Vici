# Software included with Wasm Spindle

Wasm Spindle includes MIT-licensed components from Spindle and Dext. Their licenses are in `spindle/LICENSE` and `dext-engine/LICENSE` in the source tree. Each dependency below retains its own license. The second column gives paths inside the unpacked extension. In the source column, `chrome/` is relative to `spindle/`, and `wasm-linux/packages/` is relative to the repository root.

| Part | In the build | License | Source |
| --- | --- | --- | --- |
| Rust crates compiled into the package | `web/spindle_embed_bg.wasm.gz` | Each crate's own: MIT, Apache-2.0 and the other permissive licenses `deny.toml` allows | crates.io, at the versions in `Cargo.lock` |
| SQLite | `web/spindle_embed_bg.wasm.gz` | Public domain | <https://sqlite.org>, the version `sqlite-wasm-rs` bundles |
| v86 pure-JS 9p & in-memory filesystem server (no x86 emulator) | `wasm-linux/v86/` | BSD-2-Clause | <https://github.com/copy/v86> (`lib/9p.js`, `src/browser/filestorage.js`, `lib/filesystem.js`, `lib/marshall.js`) |
| Zstandard single-file decoder | `wasm-linux/zstd.wasm.gz` | BSD-3-Clause (`licenses/Zstandard.txt`) | <https://github.com/facebook/zstd> (`v1.6.0`, see `wasm-linux/packages/zstd-wasm/`) |
| Linux kernel for the WebAssembly architecture (`arch/wasm`) | `wasm-linux/vmlinux.wasm.zst` | GPL-2.0 (`licenses/GPL-2.0.txt`) | <https://github.com/tombl/linux>, at the commit pinned in `chrome/wasm-linux/build-kernel.sh`, with Spindle's patches in `chrome/wasm-linux/kernel/` |
| BusyBox (`sh`/`hush` and core POSIX applets) | `wasm-linux/flat/` | GPL-2.0 (`licenses/GPL-2.0.txt`) | <https://github.com/tombl/busybox>, at the commit pinned in `chrome/wasm-linux/build-userland.sh`, with Spindle's patches in `chrome/wasm-linux/busybox/` |
| musl and LLVM compiler-rt builtins (statically linked into guest binaries) | `wasm-linux/flat/` | MIT; Apache-2.0 with LLVM exceptions | <https://github.com/tombl/musl> and <https://github.com/tombl/llvm-project>, at the commits pinned in `chrome/wasm-linux/build-toolchain.sh` |
| Python 3.14 with zlib, bzip2, SQLite, liblzma, OpenSSL and static Pillow | `wasm-linux/flat/` | PSF-2.0; Zlib; bzip2 BSD-style; public domain; 0BSD; Apache-2.0; MIT-CMU | The releases pinned in `chrome/wasm-linux/build-python.sh` and `wasm-linux/packages/pillow/` |
| Pillow (`PIL`) with libjpeg-turbo and libwebp | `wasm-linux/flat/` | MIT-CMU (Pillow); IJG / BSD-3-Clause / Zlib (libjpeg-turbo 3.2.1); BSD-3-Clause (libwebp 1.6.0) | <https://python-pillow.org>, <https://libjpeg-turbo.org>, <https://chromium.googlesource.com/webm/libwebp> |
| pip (pure-Python package installer) | `wasm-linux/flat/` | MIT | <https://github.com/pypa/pip> (`pip-26.3.1`) |
| IANA Time Zone Database (`/usr/share/zoneinfo`) | `wasm-linux/flat/` | Public domain | <https://www.iana.org/time-zones> (`tzdata`, pinned in `chrome/wasm-linux/build-image.sh`) |
| OpenSSL (`/usr/bin/openssl`, `libssl`, `libcrypto`, statically linked in `spindle-proxy`, `curl`, `python3`, `git`) | `wasm-linux/flat/` | Apache-2.0 | <https://github.com/openssl/openssl> (`openssl-3.5.10`) |
| Mozilla CA Certificate Bundle (`/etc/ssl/certs/ca-certificates.crt`) | `wasm-linux/flat/` | MPL-2.0 | <https://curl.se/docs/caextract.html> (`cacert-2026-12-03.pem`) |
| curl (`/usr/bin/curl` and `libcurl`, statically linked in `git`) | `wasm-linux/flat/` | curl license (MIT-like) | <https://curl.se> (`curl-8.24.0`) |
| jq and Oniguruma (`/usr/bin/jq`) | `wasm-linux/flat/` | MIT (jq 1.8.2); BSD-2-Clause (oniguruma 6.9.10) | <https://github.com/jqlang/jq>, <https://github.com/kkos/oniguruma> |
| XZ Utils / liblzma (`/usr/bin/xz` and `liblzma`) | `wasm-linux/flat/` | 0BSD | <https://tukaani.org/xz/> (`xz-5.8.5`) |
| Git (`/usr/bin/git` multicall with Smart-HTTP/HTTPS) | `wasm-linux/flat/` | GPL-2.0 (`licenses/GPL-2.0.txt`) | <https://git-scm.com> (`git-2.56.1`, with NOMMU `posix_spawn` patch in `wasm-linux/packages/git/`) |
| SQLite CLI (`/usr/bin/sqlite3`) | `wasm-linux/flat/` | Public domain | <https://sqlite.org> (`sqlite-autoconf-3540100`, 3.54.1) |
| zip CLI (`/usr/bin/zip`, linked with `zlib`) | `wasm-linux/flat/` | MIT (Spindle); Zlib | `wasm-linux/packages/zip/zip.c`, <https://zlib.net> |
| QuickJS-NG (`/usr/bin/qjs`, `/usr/bin/node`, `/usr/bin/npm`, `/usr/bin/npx`, linked with `zlib`; Spindle's JS package client, not upstream Node or npm) | `wasm-linux/flat/` | MIT; Zlib | <https://github.com/quickjs-ng/quickjs> (`v0.18.0`, with NOMMU `posix_spawn`, zlib & module normalizer patch in `wasm-linux/packages/quickjs/`) |
| Dropbear `dbclient` (`ssh`) and `dropbearkey`, including LibTomCrypt and LibTomMath | `wasm-linux/flat/` | MIT and bundled component licenses (`licenses/Dropbear.txt`) | <https://github.com/mkj/dropbear> (`DROPBEAR_2026.95`, client-only NOMMU and Spindle SOCKS5h changes in `wasm-linux/packages/dropbear/`) |
| PCRE2 (statically linked into `rg`, no JIT) | `wasm-linux/flat/` | BSD-3-Clause (`licenses/PCRE2.txt`) | <https://github.com/PCRE2Project/pcre2> (10.46 via `pcre2-sys` 0.2.10) |
| ripgrep (`rg`) and its Rust crate dependencies | `wasm-linux/flat/` | ripgrep: MIT or Unlicense; crates: MIT, Apache-2.0 or Unlicense | <https://github.com/BurntSushi/ripgrep> (pinned in `chrome/wasm-linux/build-image.sh`, `libc` patched via `build-rust.sh`) |
| Rust standard library (statically linked into `spindle-agent`, `spindle-tools`, `rg`) | `wasm-linux/flat/` | MIT or Apache-2.0 | Nightly pinned in `chrome/wasm-linux/build-rust.sh`, with patches in `chrome/wasm-linux/rust/patches/` |

The Wasm fork's build recipes and patches for Linux and BusyBox (`spindle/chrome/wasm-linux/`) and Git (`wasm-linux/packages/git/`) are at <https://github.com/SiliconState/WASM_Spindle>. The recipes pin the upstream sources; this repository does not include full upstream archives.
