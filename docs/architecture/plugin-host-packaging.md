# Plugin host packaging, security and licenses

`nodaw-plugin-host` is a second executable that loads native code the user
chose. This page says how it ships, what it is given, what is and is not
protected, and how plugin licenses are handled. The protocol and the engine
integration are in [plugin-host.md](plugin-host.md).

## Bundling

- **Sidecar.** The helper is a Tauri sidecar: `src-tauri/tauri.bundle.conf.json`
  declares `bundle.externalBin: ["binaries/nodaw-plugin-host"]`, and
  `scripts/build-plugin-host.mjs` builds it in release mode and copies it to
  `src-tauri/binaries/nodaw-plugin-host-<target triple>` (gitignored). The
  overlay is passed only to builds (`pnpm build`, `pnpm build:no-bundle`, the
  release workflow), so `cargo test`, clippy and `pnpm dev` never need the file.
- **Where it ends up.** Tauri installs the sidecar next to the app binary
  without the triple (`/usr/bin/nodaw-plugin-host` in the `.deb`, the same
  folder as `nodaw` in the AppImage and `--no-bundle`, `Contents/MacOS` on
  macOS, the install folder on Windows). The app looks there
  (`plugin_host::hub::helper_binary`), or at `NODAW_PLUGIN_HOST` for tests.
- **Dev.** `pnpm dev` runs `scripts/build-plugin-host.mjs --dev` first, which
  builds the helper into `target/debug` next to the dev app.
- **One version, one protocol.** The helper's crate version must equal the
  app's (the build script and `pnpm release:verify` check it), and
  `nodaw-plugin-host version` prints `{"version", "protocol"}`.
  `PROTOCOL_VERSION` (`crates/plugin-ipc/src/ring.rs`) covers the ring layout
  and the control messages and is bumped on any change. At start the app runs
  `version` (5 s timeout); a helper of another protocol is not used, and every
  plugin action reports "the plugin host helper … speaks protocol N, this app
  needs M; reinstall NoDAW" instead of hanging. The ring header carries the same
  number, so even a helper that skipped the check is refused.
- **Release verify.** `pnpm release:verify` checks the overlay, the version
  match and — when a sidecar is built — that it reports the app's version and
  protocol; `--check-plugin-host` makes a missing sidecar fail;
  `--artifacts <dir>` on Linux checks that every `.deb` contains
  `/usr/bin/nodaw-plugin-host`.

## What the helper is given (least privilege)

- **Only three things:** the plugin's file path, the shared-memory ring and the
  control pipe (stdin/stdout). No secrets, no database, no project path; state
  blobs travel as bytes the helper hands to the plugin.
- **Environment.** `crates/plugin-ipc/src/process.rs` starts every helper
  (`run`, `scan`, `version`) with a cleared environment and an allowlist:
  locale (`LANG`, `LC_*`), home and per-user folders (`HOME`, `XDG_*`,
  `APPDATA`…), the display (`DISPLAY`, `WAYLAND_DISPLAY`, `XAUTHORITY`), GUI
  scaling and the Windows system and shared folders (`Path`, `ProgramData`,
  `PUBLIC`, `ALLUSERSPROFILE`…, compared without case on Windows, where the
  system writes `Path` and `ProgramData` in its own case; before that they
  were dropped and plugins missed their shared data and DLL search path).
  NoDAW's own variables
  (`NODAW_*`, `TAURI_*`) and anything else never reach it. The working
  directory is the temporary folder. A test keeps the list free of
  secret-looking names.
- **No webview path to it.** Only Rust code in `src-tauri/src/plugin_host`
  starts helpers, through `crates/plugin-ipc`; the webview reaches plugins only
  through the typed `plugins.*` commands, none of which takes a program,
  arguments or an environment, and the capabilities grant no shell or process
  permission (`tests/Support/plugin-host-boundary.test.ts`).
- **What this does not do.** It limits what NoDAW hands over; it does not
  sandbox the plugin. A plugin runs with the user's rights and can read the
  user's files and use the network like any program the user starts. OS
  sandboxing (Flatpak portals, App Sandbox, AppContainer) would be optional
  hardening on top, not a claim made today. The Plugins page and "Plugins and
  licenses" say so in plain words.

## Scan safety

- Every CLAP file is scanned in a disposable `nodaw-plugin-host scan` process
  with a 30 s timeout, at most four at a time.
- A crash or a hang blocklists the file until it changes
  (`<app cache>/plugins/blocklist.json`, keyed by size and modification
  time). The scanner keeps it natively because it runs before and without the
  webview; its outcome is persisted in SQLite through the plugin index
  (`plugin_index_plugins.status = "blocklisted: <reason>"`), shown on the
  Plugins page with the reason, and **Retry** (`plugins.retry_blocked`) lifts
  the block for the next scan. A file that fails before any plugin descriptor
  is read still gets a report with the file-level `error`, so it reaches the
  index, the page (with Retry) and the diagnostics.
- A crash in an offline render (a preset measurement, an export) fails that
  render only. Only playback crashes count toward switching a plugin off for
  the session (three; **Reload plugin** undoes it).

## Diagnostics

- Helper logs and crash reasons go to the native log and, per instance, into
  the engine telemetry (`plugins[].warning`, `crashed`, `misses`, CPU), which
  the Sound drawer's plugin card shows.
- The diagnostics bundle (Settings → Diagnostics, the error log's export) has a
  `plugins` section: every installed plugin with name, vendor, version, kind,
  scan status and reason, and its running instances' CPU, misses, crash and
  latest warning. File paths never leave the computer: a plugin file is
  reduced to its name, paths inside reasons and warnings (POSIX, drive, UNC,
  `~/` and `file://` paths, also with spaces in folder names) to
  `…/<last segment>`, and the user's plugin folders in the exported settings
  to `[folder n]`. A file whose first scan failed is listed under its file
  name with the reason.

## Platform status

**Tested: Linux (Ubuntu, GNOME on Wayland).** `pnpm build:no-bundle` puts the
helper next to the release binary and plugins load from it; the `.deb` bundle
contains `/usr/bin/nodaw-plugin-host`. Plugin editors open as X11 windows of
the helper through XWayland (Surge XT checked). AppImage and rpm take the
sidecar the same way. Flatpak-style sandboxes are out of scope: a sandboxed
app could not see plugins in the host's CLAP folders without filesystem
holes, and the helper would need its own permissions.

**Not tested here — checklists for the cross-platform release:**

### macOS

- [ ] Main app keeps the strict hardened runtime (no new entitlements).
- [ ] Sign the helper with `src-tauri/entitlements/plugin-host.entitlements`
      (`disable-library-validation` to load plugins signed by other teams or
      unsigned; `allow-jit` and `allow-unsigned-executable-memory` for plugins
      that compile code at run time). Tauri signs sidecars with the app's
      identity but not with per-binary entitlements: re-sign
      `Contents/MacOS/nodaw-plugin-host` with
      `codesign --force --options runtime --timestamp --entitlements src-tauri/entitlements/plugin-host.entitlements -s "$APPLE_SIGNING_IDENTITY"`
      before the app bundle is signed and notarized, then verify with
      `codesign -d --entitlements - …`.
- [ ] Notarize; check that Gatekeeper accepts the app and that a quarantined,
      unsigned plugin still loads in the helper.
- [ ] Apple Silicon: an arm64 helper cannot load x86_64-only plugins (Rosetta
      translates whole processes). Decision for the first release: ship the
      arm64 (or universal) helper only and declare x86_64-only plugins
      unsupported on Apple Silicon; a second x86_64 helper run under Rosetta is
      possible later because each instance is its own process.
- [ ] Plugin editors: floating windows and embedding into a helper-owned Cocoa
      window (embedding is implemented for X11 only so far; plugins without
      floating support need it).
- [x] VST3: bundles load through `bundleEntry`/`bundleExit` with a
      CFBundleRef (`crates/plugin-host/src/vst3/module.rs`; arm64 bundles need
      at least an ad-hoc signature, e.g. `codesign --force --deep --sign -`).
- [ ] VST3: attach `IPlugView` with `kPlatformTypeNSView`, and read presets
      from `~/Library/Audio/Presets/<vendor>/<plugin>`. AudioUnit hosting is a
      separate, later decision.
- [ ] Sitala (VST3 drum sampler) loads and runs headless but plays silence:
      its factory kits (`kit://<name>/…`, inside the bundle's `Resources/Kits`)
      are not found from the helper process.

### Windows

- [ ] The helper is a GUI-subsystem program (`windows_subsystem = "windows"`)
      and is started with `CREATE_NO_WINDOW`: no console window flashes.
- [ ] Sign `nodaw-plugin-host.exe` with the same certificate as the app
      (`scripts/sign-windows.ps1` through `bundle.windows.signCommand`, which
      Tauri also applies to sidecars); verify both with `signtool verify /pa`.
- [ ] SmartScreen: check that an unsigned or newly signed helper does not
      trigger a prompt of its own after the installer was accepted.
- [ ] Plugins that need their own runtime DLLs (MSVC redistributables, their
      own folder): the helper keeps `PATH`, `SystemRoot` and the program
      folders, and Windows searches the plugin's folder for its dependencies
      when the plugin uses `LoadLibraryEx` with altered search paths — check
      one such plugin.
- [ ] Plugin editors: floating windows and Win32 embedding (not implemented yet).
- [ ] VST3: bundles from `%COMMONPROGRAMFILES%\VST3` load through
      `InitDll`/`ExitDll` (implemented, untested); check the class-id byte order
      of `vst3::uid` against a real `.vstpreset` header, single-file `.vst3`
      modules, and `IPlugView` with `kPlatformTypeHWND`.

## Licenses

What NoDAW does, as the app's "Plugins and licenses" text
(`PLUGINS_AND_LICENSES.txt`, About dialog) states it:

- NoDAW ships **no third-party plugin binaries** and its factory sounds,
  presets, style cards and templates **depend on no plugin**; plugin sounds are
  always optional, and a project plays its stand-in or frozen stem without the
  plugin.
- It loads the CLAP plugins the user installed, each in the helper process.
  GPL plugins (Surge XT, Dexed, OB-Xf, Dragonfly Reverb) are obtained by the
  user from their authors and run as separate programs. The separate process
  is not presented as a universal legal answer.
- Vital: the source is GPL-3.0, but its factory presets and its name are not
  redistributable; NoDAW never ships or indexes its content as its own.
- VST trademark and logo rules apply only if VST3 hosting is added later.
- The CLAP headers and clack are MIT/Apache-2.0; `pnpm notices` lists them with
  every other crate in `THIRD_PARTY_NOTICES.txt`.
- This is an engineering reading of the licenses, not legal advice. Shipping
  plugins together with the installer would need counsel first.
