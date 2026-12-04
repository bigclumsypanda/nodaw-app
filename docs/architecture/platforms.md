# Platforms (Linux, Windows, macOS)

Guides: [../windows.md](../windows.md) (building and running on Windows), [../macos-plugin-gaps.md](../macos-plugin-gaps.md) (macOS plugin hosting and open items), [../vst3-compatibility.md](../vst3-compatibility.md).

## One branch for every platform

- One `main` branch builds for all three desktop platforms; a port branch only brings a platform up and is merged back.
- Linux is the reference platform: a change made for another platform keeps Linux's behavior unless the change is meant for every platform and says so.

## Platform code lives in its own module

- Platform code lives in its own module: A Rust module whose behavior differs per platform is a folder with one file per platform behind the same API, chosen once: `#[cfg_attr(target_os = "linux", path = "linux.rs")]` … `mod sys;` (`crates/plugin-ipc/src/wake/`: `Doorbell` per bell; `src-tauri/src/plugin_host/activity/`: `tree_usage`), or `#[cfg(...)] #[path = "window_<platform>.rs"] mod window;` (`crates/plugin-host/src/main.rs`).
- Shared code calls the module and carries no `cfg`; a `cfg` inline is for a line or two (a handle type, a constant).
- Platform dependencies go in `[target.'cfg(...)'.dependencies]`; C/C++ differences stay in the build script or a forced-include header (`crates/fx-sys/native/nodaw_eurorack_msvc.h`).

## Every platform gets a branch

- **Every platform gets a branch**, also the ones not implemented yet (`unmeasured.rs`, `poll.rs`, an error that names the platforms that have it), so each target compiles.

## The same features on every platform

- The same features on every platform: When you work on one OS and notice that a feature you touch is not implemented for it (a runtime or library shipped for another platform only, a branch that answers "not on this platform", a script that runs only in another OS's shell or toolchain), implement it for this OS as part of the work instead of working around it:
  - When that is out of reach, say so and record it in the platform's notes as a follow-up.

## Cross checks

- `pnpm check:cross` (part of `check:all`): runs clippy `-D warnings` on the pure-Rust crates (`nodaw-plugin-ipc`, `nodaw-plugin-host`, `nodaw-dsp` without its C++) for the two platforms this machine is not; the targets come with `rust-toolchain.toml`.
- The C++ crates and the app crate need the platform's own compiler and SDK: they are checked there.

## Windows plugins on Linux (paused)

- Windows plugins on Linux (Wine + yabridge) are paused: the code stays, gated by the `src-tauri` Cargo feature `windows-plugin-bridge`, off in every build (`pnpm dev`, `pnpm build`, all platforms).
- Without it `src-tauri/src/plugin_host/bridge.rs` leaves yabridge plugins out of the scans and refuses to start a helper for one (a project that names one plays its frozen stem or the role default with `missing-plugin`), and the Plugins page's Windows section shows only when bridged plugins are reported.
- Why: with Wine 9.22+ (Wine 10 here) mouse input in a bridged plugin's window lands offset by the window's screen position, so knobs cannot be moved — yabridge 5.1.1 and its `new-wine10-embedding` branch alike (yabridge issue #382; fix proposed in PR #489).
- Sound, presets, captures, offline renders and live playback did work.
- To work on it again: `node scripts/build-plugin-host.mjs --dev && pnpm tauri dev --features windows-plugin-bridge`; resume (make the feature default, drop this note) once plugin windows take mouse input with current Wine.

## Webview frame rate

- The webview follows the display's refresh rate (`src-tauri/src/webview_frame_rate`): WebKitGTK paces page rendering near 60 fps by default (its `PreferPageRenderingUpdatesNear60FPS` feature, as in Safari) although its DRM vblank monitor follows the screen:
  - Linux turns the feature off for the app's webview (feature API looked up at run time, absent before WebKitGTK 2.42).
- Measured on a 165 Hz screen: `requestAnimationFrame` 60 → 165 fps while nothing changes.
- Frames with changes then run as fast as the presentation path allows: on a hybrid AMD iGPU + NVIDIA desktop the default DMA-BUF/GBM path still presents at 60 (a bare WebKitGTK window too; `WEBKIT_DMABUF_RENDERER_FORCE_SHM=1` reaches 165 at about 60 % of a core under a full-window animation, so it is not a default).
- WebView2 follows the display; WKWebView's pacing on macOS has no public switch.

## Notes per platform

- Notes per platform: building and running on Windows [windows.md](../windows.md); macOS plugin hosting and its open items [macos-plugin-gaps.md](../macos-plugin-gaps.md).
- Code checked on one platform only says so in its comment ("Checked on Windows only").
