# macOS: plugin hosting, what works and what is left

Checked on Apple Silicon (macOS, arm64) with a dev build (`pnpm dev`), through the MCP server and the helper's `render` example.

## Works now

- CLAP and VST3 plugins in `~/Library/Audio/Plug-Ins/{CLAP,VST3}` scan, load, render offline and export: Surge XT, OB-Xf, Dexed, Six Sines, Odin 2, Tyrell N6, Zebra2/Zebralette, Dragonfly Reverb, Chow Tape Model, TDR Nova, TDR Kotelnikov, sfizz.
- Presets: Surge XT, u-he (CLAP preset discovery), VST3 program lists (Dexed, Six Sines, Zebra2), OB-Xf `.fxp` patches (new `StateFileFormat::FxpChunk`).
- OB-Xf patches first loaded as the plain `.fxp` chunk and every patch played the plugin's init sound (a loud, open sawtooth: the "hum" in Neon Drive Night's bass). Fixed: the chunk is wrapped into the plugin's own single-program state (`vendor_presets/obxf.rs`). Songs captured before the fix must be captured again (done for the five songs); a project that holds such sounds keeps them until removed.
- Plugin effects on tracks, buses and the master, VST3 effects included.
- Five songs written and exported (`~/Music/NoDAW/Genres`, project `~/Music/NoDAW/Plugin Genres.nodaw`).

## Fixed in this pass

- sfizz build on arm64 (`PATCHES.md` #16, #17), `rustix` as a unix dependency.
- VST3 bundles on macOS: `bundleEntry`/`bundleExit` with a `CFBundle` (`crates/plugin-host/src/vst3/module.rs`).
- Blocklist entries carry the helper version, so a helper that learned to load a plugin retries it.
- `set_sound`/`write_tracks` declare the plugin alias when a project sound captured in another song is reused.
- Orphan shared-memory rings of a crashed app are removed on macOS (`process_alive`).
- `examples/render`: `--keys`, `--wait`.

## To fix

1. **Sitala (VST3 drum sampler) plays silence.** It scans, loads, takes its state (default kit `Clean 808`, `kit://Clean%20808/…`, factory kits in `Sitala.vst3/Contents/Resources/Kits/*.sitala`, ZIP files) and runs, but the peak is 0 for notes 36–51 (its pad map), also with a wait before the first block and with the state loaded. Pumping the main `CFRunLoop` in the helper's command loop did not help (reverted). Not yet checked: where Sitala looks for factory kits from the helper process (`fs_usage` needs root), whether it needs a Cocoa message loop (`NSApplication`) for its kit loader, and whether the kit must be copied to a user kits folder first. Other JUCE VST3 sample players may share the cause.
2. **AudioUnit is not hosted.** Many macOS plugins ship AU or VST3 only; AU needs its own backend (decision pending, [plugin-host-packaging.md](architecture/plugin-host-packaging.md)).
3. **Plugin editors on macOS.** Floating windows and embedding into a Cocoa window are not implemented (X11 only); `IPlugView` with `kPlatformTypeNSView` is open. Without editors, sounds can only be chosen from presets and parameters, "Capture sounds…" for closed containers does not work.
4. **Free plugin catalog is empty on macOS** (`plugins list` → `free`). The plugins here were installed by hand: a `.pkg` unpacked with `pkgutil --expand-full` into the user folders (no sudo), unsigned bundles signed ad hoc (`codesign --force --deep --sign -`). Wanted: catalog entries per platform (url, sha256, signer check), a `.pkg` payload unpack with path and size checks in `plugin_install/unpack.rs`, data folders (Surge XT `~/Library/Application Support/Surge XT`, u-he `~/Library/Application Support/u-he/<plugin>` and `~/Library/Audio/Presets/u-he`, OB-Xf `~/Library/Application Support/Surge Synth Team/OB-Xf`), ad-hoc signing for unsigned bundles.
5. **Presets of Dexed, Six Sines, Odin 2, sfizz, Sitala are anonymous or only `default`.** Dexed/Six Sines come as VST3 program lists (`program-N`, names of Dexed's cartridge only), Odin 2 reads `.odin` only from `/Library/Audio/Presets/odin2`, which the macOS installer fills but NoDAW does not install (user folder not read). A measured `character` exists only after the background measurement ran.
6. **Sampler plugins with a library.** Done: the `plugins` tool's `add_sfz` makes the SFZ instruments of any folder sounds of the sfizz plugin (`plugins.library_add_sfz` with `assistant: true`).
7. **Tonal balance of synthesized acoustic parts.** "Quiet Hours" (piano, cello, strings from synth plugins) measures −15…−20 dB under the orchestral curve at 125–250 Hz; level changes did not fix it (sources are thin below 250 Hz). Better sources (a sampled cello, a piano) or an automatic low-mid fill.
8. **Quality gate on macOS.** `pnpm check:rust` fails on `clippy -D warnings` (dead code of Linux-only items: `realtime.rs` `RTKIT_THREAD`/`Promotion::{Direct,Rtkit}`, `plugin-host` `editor.rs` `DEFAULT_SIZE`, `vst3/editor.rs` `Closed`/`view`); `cargo-nextest` is not installed by `pnpm install`; `crates/plugin-host/tests/vst3.rs` runs no test on macOS (fixtures are Linux-only). The `nodaw` crate's tests did not even compile on macOS (three tests called the Linux-only `vst3_bundle`; now gated), and four `plugin_host` tests still fail there: `plugin_scans_are_cached` (blocklisted report loses its plugins; fails the same with the blocklist version check off), `a_sampler_loading_in_the_background_settles_before_an_offline_render`, `offline_plugin_tracks_settle_side_by_side`, `a_live_sampler_shows_its_loading_and_chases_held_notes_once_ready` (the settle logic reads `/proc`). They need macOS equivalents (process tree, open files) or a Linux gate.
9. **MCP server stops with every app restart** (`autoStart` is off by default). A dev rebuild of a watched crate restarts the app and the server stays down until Start is pressed (Start with NoDAW keeps it up). A Rust edit does not reload the webview (Tailwind reads `src` only); a frontend change that hot reload cannot apply still does, closing the open project.
10. **Realtime on macOS** (not measured): `SCHED_FIFO`/RealtimeKit are Linux-only, the helper's parent-death signal too (it relies on stdin closing). The `os_sync_wait_on_address` doorbell is wired since pass 3. Live playback quality on macOS is unmeasured; only offline renders were checked.
11. **Live playback was not heard.** All results above are offline renders, exports and metrics (`listen`), not listening through the speakers.

## Pass 2: heavy free plugins

Installed from the vendors' signed packages into /Library/Audio/Plug-Ins: Vaporizer2, Shortcircuit XT, Cardinal, Monique, Podolski, TAL-NoiseMaker, sforzando, Airwindows Consolidated, BYOD, ChowMatrix, ChowCentaur, ChowKick, ChowMultiTool, TAL Reverb 4/Chorus-LX/Filter-2/DAC/Dub-X; Neural Amp Modeler (unsigned) in ~/Library. 70 CLAP/VST3 builds render and open their editors headless. Three songs (Vapor Skyline, Glass Garden, Iron Tide) were written through the MCP tools and exported (~/Music/NoDAW/macOS Heavy Plugins).

Fixed: Cocoa plugin editors (CLAP + VST3), main run loop in the helper, VST3 bus arrangement order (iPlug2/NAM silence), sforzando preset-provider crash, VST3 All Notes Off as note-offs (Vaporizer2 silence), helper exits with _exit (JUCE NSURLSession crashes blocklisted ChowMatrix), u-he .h2p presets for VST3-only builds, placeholder program lists, plugin ids with spaces (sforzando), Measure again for silent presets, plugin names in find_sounds, drums role offers kits only, catalog entries, MCP call timeout 30 min, set_sound `sound` alias, standard folder list refresh. Dev tools: `pnpm dev:mcp`, `pnpm dev:bridge`, examples `editor`, `render --dump-state/--reset/--notes-off/--app-order`.

Still open after pass 2 — all closed in pass 3 below.

## Pass 3: open items, gates, macOS-only bugs

The items left after pass 2:

1. **Open editor on a prepared (render-ahead) track** works in the app: the editor session makes the track live first, and all four tracks of Vapor Skyline opened their windows, also after close and reopen. The failure seen in pass 2 came from calling `plugins.open_editor` directly through the bridge, which skips that step (the native error then reads "the plugin is not running on this track"). While the song plays the button is locked on purpose (edit lock).
2. **Odin 2 CLAP editor** opens: its clap-juce wrapper answers `show` with false although the editor is attached and draws. An embedded editor now only logs a refused `show` (`crates/plugin-host/src/editor.rs`; marked for a check on Linux X11). **Dragonfly Early Reflections** (CLAP and VST3; Hall, Room and Plate are fine) never ends its first Core Animation commit: its OpenGL view redraws inside one `nextEventMatchingMask` call. A plugin bug; the helper now ends itself when one event fetch runs past 10 s (`main_loop.rs` `watch_fetches`), so the app sees a crash with a Reload instead of a plugin that never answers.
3. Sitala 2 needs a license — unchanged, not a host bug.
4. **Sound words**: brightness words are relative to the measured presets of the preset's role (`PluginBrightnessScale`, `PLUGIN_BRIGHTNESS_QUANTILES`): on 6 500 measured presets dark/warm/bright went from 76/89/6 % to 20/45/26 %. **listen** reports the tonal distance through the master too (`AutoMasterReport.masteredBandsDb`, the `#master` stem: automatic EQ, glue and `fx master`). **`oct` on chords**: plain, strum and pick chords followed it; `style=piano` left the left hand where it was. Both hands move now.
5. **Quality gates**: `pnpm check:all` green on macOS. What it took:
   - `filesystem/unix.rs`: the secure path walk refused macOS's own `/var`, `/tmp`, `/etc` aliases of `/private` (every temporary folder), so saves, the vault and exports failed there; they are followed, any other symlink is still refused.
   - Elements, Rings and Clouds handles start in zeroed memory (`nodaw_new_zeroed`): upstream relies on zeroed static memory and Elements' tube delay pointer is never initialized. glibc happened to hand out zero pages; on macOS Elements read past its delay line (SIGBUS) and sounded different on every run.
   - The playback reclaim condvar is initialized off the audio thread: macOS's pthread condvar allocates on first use, so the first `notify_one` in the callback allocated.
   - Library imports and SFZ scans compare canonical roots (`/var` vs `/private/var`).
   - Plugin settle on macOS reads the helper's process tree through libproc (CPU, disk reads), so background work is seen and heavy samplers do not render before they load. macOS has no counter of page-cache reads, so a cached load of a non-heavy plugin is not seen as loading.
   - Idle helpers: about 9 % of a core each before (1 ms run loop turns, 100 µs ring polling), about 0.5 % now (`os_sync_wait_on_address`, run loop source).
   - Tests: the MP3 decoder looks in Homebrew's folders, the slow-loader fixture reads its own executable (`/proc/self/exe` is Linux-only) uncached on macOS, the crashing helper is `/usr/bin/false`, chain loudness skips chains whose pack is not installed instead of measuring a sine, Linux-only `realtime.rs` items are gated.
   - Environment: `cargo install cargo-nextest`, `rustup target add wasm32-unknown-unknown`, `brew install lame`. Run the Rust gate with `CARGO_TARGET_DIR=target/claude-check` (or stop `pnpm dev`): a dev build of the same crates in `target/debug` breaks linking.

Still open:

- No content packs are installed on this Mac (`~/.cache/nodaw/content` and the app's content folder are empty), so the content acceptances (chain loudness of the sampled guitar/bass/keys chains, pack levels, tuning) did not run here.
- Checked on Linux together with the Windows port (`pnpm check:all`, full test tier with the content packs installed: the zeroed eurorack handles pass the gcc build's render acceptances). A refused `show` of an embedded editor is tolerated on macOS only; Linux and Windows keep reporting it as an error. The merged branch was not rebuilt on Windows or macOS yet: run `pnpm check:all` there.
- AudioUnit hosting, the free catalog for macOS, realtime priority on macOS and listening to live playback (pass 1 items 2, 4, 10, 11) are unchanged.
