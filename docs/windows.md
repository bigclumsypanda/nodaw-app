# Building and running NoDAW on Windows

NoDAW was developed on Linux; this page lists what a Windows x64 machine needs
and what differs there. Everything else (pnpm scripts, gates) is the same as
in `CLAUDE.md`.

## Tools

- **Visual Studio 2022 or newer** with the _Desktop development with C++_
  workload (MSVC, Windows SDK). The Rust toolchain is the MSVC one
  (`x86_64-pc-windows-msvc`, rustup's default host on Windows; the version
  and the targets are pinned in `rust-toolchain.toml`).
- **CMake from cmake.org** (or the one Visual Studio ships). sfizz is built with
  CMake's default Visual Studio generator. A MinGW CMake that comes first on
  `PATH` (Strawberry Perl installs one in `C:\Strawberry\c\bin`) cannot build it:
  set `CMAKE` to the right binary, for example in `~/.cargo/config.toml`:

  ```toml
  [env]
  CMAKE = 'C:\Program Files\CMake\bin\cmake.exe'
  ```

  `crates/sfizz-sys/build.rs` honors `CMAKE`, configures only when the option
  set changes (a stamp in the build folder) and starts over from a fresh cache
  when another CMake or generator is used.

- **Node.js ≥ 22.13 and pnpm 12.9.1** (Corepack fetches pnpm).
- **WebView2** (part of Windows 11).
- **cargo-nextest** for `pnpm check:rust` (`https://get.nexte.st/latest/windows`).
- **libmp3lame.dll** (x64) for MP3 exports: next to `nodaw.exe`
  (`target/debug` for `pnpm dev`) or named by `NODAW_LAME_LIBRARY`. NoDAW only
  encodes; the tests decode with nanomp3, so a LAME build without its hip
  decoder is enough.

## Faster local builds (machine settings, not in the repository)

- `linker = "rust-lld.exe"` under `[target.x86_64-pc-windows-msvc]` in
  `~/.cargo/config.toml` links the app several times faster than `link.exe`.
- `CARGO_PROFILE_DEV_DEBUG=line-tables-only` keeps backtraces with file and
  line while skipping most of the PDB work, the slowest part of a Windows
  debug link.
- Without a page file the commit limit is the physical memory: limit cargo's
  parallel jobs (`[build] jobs = 10` on 16 threads), or compiles fail with
  "The paging file is too small for this operation to complete".
- `pnpm dev --no-watch` keeps a running app (and its unsaved project) while
  Rust sources change; restart it to load them. Vite still reloads the
  frontend.
- A running dev app keeps `nodaw-plugin-host.exe` busy; Windows refuses to
  replace a running executable but allows renaming it, which
  `scripts/build-plugin-host.mjs` does. Running `cargo test` beside a running
  app, use another `CARGO_TARGET_DIR`.

## Content and model packs

- `pnpm content:fetch` extracts its downloads with Windows' own bsdtar
  (`System32	ar.exe`): Git Bash's GNU tar takes `C:` for a remote host.
- Model packs ([model-packs.md](architecture/model-packs.md)) build here too: the ONNX exports run
  through `uv`, ONNX Runtime comes as Microsoft's `onnxruntime.dll`, and
  `nodaw_whisper.dll` and `sa3.dll` are built with MSVC (static C runtime, so
  they need no VC++ redistributable). Set `CMAKE` to cmake.org's CMake first,
  as for sfizz.

## Plugins

- Standard folders: `C:\Program Files\Common Files\CLAP|VST3` and the per-user
  `%LOCALAPPDATA%\Programs\Common\CLAP|VST3` (no administrator rights needed).
  A folder named `.clap` is searched, since vendors such as TAL and Cardinal
  ship their Windows CLAP files inside one.
- Free plugins NoDAW installs itself: `src-tauri/src/plugin_install/catalog-windows.json`
  (zip releases only; installers that need administrator rights stay links).
- The helper hands plugins a standard output that goes to stderr; its
  protocol channel is a private duplicate of the original handle (plugins that
  log to stdout, such as OB-Xf and Six Sines, broke scans before).
- VST2 plugins (`.dll`) are not hosted.
- u-he plugins find their presets in `Documents\u-he\<Plugin>.data`; NoDAW does
  not read their `.h2p` presets yet, so they offer their default sound only.

## Known differences

- Realtime scheduling of the playback thread is Linux-only (`src-tauri/src/realtime.rs`);
  cpal's WASAPI backend sets its own callback thread to
  `THREAD_PRIORITY_TIME_CRITICAL`, and a plugin helper's audio thread joins the
  multimedia scheduler's "Pro Audio" class itself (`crates/plugin-host/src/realtime.rs`).
- The default output is opened as the endpoint it is now, by its id, and the
  playback supervisor follows a change of the default itself (once a second;
  `src-tauri/src/playback/default_output/`): cpal's default-device handle
  activates through `ActivateAudioInterfaceAsync`, which failed with
  `RPC_E_CHANGED_MODE` ("Cannot change thread mode after it is set") after a
  newly plugged device (XREAL One over HDMI) became the default, while the
  same endpoint opened by its id played. On every platform a device that will
  not open is retried quietly for 15 s ("Reconnecting to the audio device…")
  before its error shows.
- WASAPI calls back with 480 frames (and with the whole device buffer at first),
  so live plugin streams delay by about 24 ms instead of one 256-frame block
  ([plugin-host.md](architecture/plugin-host.md), render path). The ring's bells are named auto-reset
  events (`crates/plugin-ipc/src/wake.rs`); the 100 µs poll before them cost
  about 1 % of a core per idle helper.
- Plugin helpers join one job object of the app that kills them when its
  last handle closes (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`,
  `crates/plugin-ipc/src/process.rs` `contain`): when the app exits or
  crashes, the system ends every helper and every process its plugin started,
  even a helper whose plugin hangs and never reads its closed stdin (the Linux
  helper's parent-death signal does the same). The job also ends a helper on
  an unhandled exception instead of showing the system's crash dialog.
  Installers may start a plugin's standalone application after installing it
  (Vaporizer2 did); that process is not NoDAW's.
- Without a page file the commit limit is the installed memory, and other
  programs' commit counts against the memory floor of the kept plugin
  instances (`memory::available_bytes` takes the smaller of free physical
  memory and free commit): they go one at a time, so switching back to a
  heavy song reloads its plugins sooner. A system-managed page file keeps
  them loaded longer.
- Windows Defender scans every sample a sampler plugin opens: loading the DRS
  kit (6 019 FLAC files) in sfizz took 23 s with Defender using most of a core.
  Excluding the sample library folder from real-time scanning shortens song
  switches with heavy libraries.
- Plugin editors: a CLAP plugin that offers a floating Win32 window opens it;
  embedded CLAP editors (`set_parent` with `WIN32`) and every VST3 editor
  (`IPlugView::attached` with `kPlatformTypeHWND`) go into a top-level window
  of the helper (`crates/plugin-host/src/window_win32.rs`). The control loop
  pumps the helper thread's messages every round, which a floating editor
  needs as much (its windows and timers live on that thread). Checked with
  Surge XT and Zebralette 3 (CLAP), Vaporizer2, Geonkick, JC303,
  Supermassive and OTT (VST3).
- `pnpm notices` does not run here yet: `execFileSync("pnpm", …)` needs a shell
  on Windows (`pnpm` is a `.cmd`), and the cargo inventory reads licenses from
  `~/.cargo/registry`, which on Windows lacks the Linux- and macOS-only crates
  (alsa, coreaudio-rs, jni …), so a Windows run would write them as `unknown`.
  Regenerate `THIRD_PARTY_NOTICES.txt` on Linux, or fetch every target's crates
  first (follow-up).
