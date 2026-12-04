# Plugin host sidecar

## At a glance

### Hosting, engine integration, score and UI

- Plugin hosting: CLAP and VST3 plugins load only in the helper `nodaw-plugin-host` (`crates/plugin-host`, clack 0.2), one process per instance — `scan <file>` prints plugins, ports, parameters and presets as JSON in a disposable process (timeout + `Blocklist`), `run` hosts one instance over JSON-line commands on stdin/stdout and a shared-memory block ring.
- `crates/plugin-ipc` holds the protocol, the ring (64 slots with compare-and-swap ownership behind typed roles — `RingProducer` in the parent, `RingConsumer`/`Claimed` blocks on the helper's audio thread, compile-fail doc tests run by `check:rust`; futex doorbell; `publish`/`collect` never wait, `wait_collect` for offline renders) and the parent client (`Helper` guard: a writer thread so request deadlines cover the pipe write, bounded queues and 64 MiB lines, kill/reap/unlink on drop, orphan cleanup).
- The helper serves restart/rescan/clear/flush callbacks, picks CLAP or MIDI notes per the note port's dialects, and counts audio-thread host allocations (ring telemetry, tested to stay zero).
- Tests run against the fixture plugins in `crates/plugin-host/fixtures`; `cargo run -p nodaw-plugin-host --example render` checks a real plugin.
- Engine integration: plan kinds `clap`/`clapFx` (`crates/dsp/src/plugin.rs`; a saved state (`stateRef`, a registered blob's SHA-256) is authoritative over the origin preset; host-less builds play silence/dry and report a substitution) become proxies in `src-tauri/src/plugin_host` through `plugin_host::wrap(factories, &plugins(), mode)` (playback `Mode::Live` never waits; exports, `listen`, stem measurement and freeze `Mode::Offline` wait without a deadline until the render is canceled — `nodaw_dsp::offline::cancel_scope`).
- The hub reserves a place under the instance limit before spawning and offers running instances to parameter-only plans without changing them; ownership moves on the audio thread when the new graph plays (no reset, chase confirms held notes, the fading graph mirrors the owner's blocks).
- The audio side is lock-free (atomic entry, fixed note-id table, bounded queue with a resync on overflow); a supervisor drains helper notices (latency/tail/params/logs, crash counts, throttled warnings; a latency change asks for a rebuild via `needs_rebuild`).
- Offline, an unavailable or crashed plugin fails the render (`Instrument::failure`/`Effect::failure`, `OfflineError::Failed`).
- `plugins.freeze_track` validates and bounds the plan, streams to `<cache>/frozen/<hash>.wav` atomically (cancelable via `plugins.cancel_freeze`), and the `stem` kind plays it from the frozen store (weakly shared, released with the last graph).
- Instruments and inserts receive the plan tempo through `set_tempo` and the timeline frame through `Instrument::seek`/`Effect::seek`.
- Score and project format: `plugin <alias> = <clap id>` plus `sound=plugin/<alias>/<sound>` and `sound.param:<id>` macros:
  - Plugin sounds are project assets `plugins/<alias>/<sound>.json` in `ProjectFile.pluginSounds` (Undo-able) with content-addressed state blobs `plugin-states/<sha256>.state` (always captured — `plugins.capture_sound`; plans carry `stateRef`, blobs reach the host through `plugins.register_states`)
  - The manifest holds the plugin lock (`ProjectPluginLocks`) and freezes (`frozen/<hash>.flac` unless `settings.portable=small`), and the compiler (`PluginTrackResolver`) plays a missing plugin's matching frozen stem or the role default with a `missing-plugin` warning.
- `PluginCatalog`/`PluginSoundService`/`PluginTrackFreezer` live in `src/Application/Plugins`.
- Plugin presets for the agent: `plugins.scan_reports` (cached, blocklisted scans of the CLAP folders) feeds `PluginIndex` (`PluginIndexBuilder`: `plugin/<plugin>/<preset>` ids, category and tags from preset folders/features, a role from `PluginRoleKeywords.ts`), mirrored in the derived SQLite tables `plugin_index_plugins`/`plugin_index_presets`:
  - `PresetFingerprinter` measures instrument presets in the background (`plugins.describe_sound`: loudness, centroid, attack, sustain, width, noisiness on a standard phrase) for `PluginSoundWords.ts` — two at a time, paused while the song plays, presets `find_sounds` showed first then one per plugin and category in turn (`PresetMeasureQueue`), a crash, hang or refused load stored with the plugin version (`failure_json`, migration 2; other failures only for the session), not offered and not retried until the plugin changes or the Plugins page's **Measure again**
  - A hidden VST3 twin's own presets are offered under its CLAP build and load through the VST3 build (`PluginTwinPresets`)
  - Vendor preset files the plugin's own discovery does not list (Vital `.vital`, Odin 2 `.odin`, TAL `.noisemakerpreset`; `crates/plugin-host/src/vendor_presets/`) load as the plugin's state through a `StateFileFormat` key (raw, or JUCE XML/`ValueTree` in the `VC2!` envelope), scan reports name their `presetFolders` (the catalog rescans when those files change) and every file preset carries a `fileStamp` that keeps measurements and remembered failures to the file as it was
  - `find_sounds` returns compact varied pages (16 by default, 60 at most, `page`, `verbose`, a count per tier, per-group quotas and numbered plugin presets measured alike folded in `SoundChoicePager`/`FindSoundsConfig.ts`)
  - `find_sounds source=plugin` (plugin sounds ranked in the quality order with the library; `details` + `sound` lists one sound's ≤40 parameters as loaded) and `set_sound preset=plugin/…` (`PluginPresetAssigner`: capture, macros from the plugin's own macros and `PluginMacroSynonyms.ts`, kept only when `plugins.macro_audibility` hears them, one Undo step with the batch; an effect preset becomes `chain=plugin/<alias>/<sound>` with `chain.param:<id>` macros, a `clapFx` insert).
- The host never sends a parameter id the plugin does not list; captures and freezes stamp the open project (`ProjectStampGuard`) and are refused in another one; a freeze renders the instrument before its plan gain.
- Plugin UI: the Plugins page (rail → Plugins: `PluginManager` — standard and user folders (a user folder is granted natively when picked, `<app data>/plugin-folders.json` through `security/folder_grants.rs` like the gear library's `gear-folders.json`; the scan walks the standard, installed and granted folders, never a folder the webview names), scan progress, switch per plugin, blocklist with retry, first-use notice, recommended free plugins), editor windows of the helper (`crates/plugin-host/src/editor.rs`: floating, else a helper window the plugin embeds into — X11 on Linux, Win32 on Windows (`window_win32.rs`, the control loop pumps the thread's messages); `plugins.open_editor`/`close_editor` on the playing instance), live capture of editor changes (`PluginEditorSessions`: 500 ms quiet → `plugins.capture_live` → one Undo step; the instance adopts the captured state), the generic parameter view and preset picker in the Sound drawer, track badges, CPU/misses and a crash banner, missing-plugin actions.
- Packaging ([plugin-host-packaging.md](plugin-host-packaging.md)): the helper is a sidecar (`scripts/build-plugin-host.mjs`, `src-tauri/tauri.bundle.conf.json` passed by `pnpm build`/`build:no-bundle`; `pnpm dev` builds it into `target/debug`), versioned with the app, checked by `nodaw-plugin-host version` against `PROTOCOL_VERSION` at start:
  - It starts with a cleared environment (`crates/plugin-ipc/src/process.rs` allowlist) in the temporary folder
  - Only Rust starts it (`tests/Support/plugin-host-boundary.test.ts`)
  - The diagnostics bundle lists plugins without paths
  - `PLUGINS_AND_LICENSES.txt` is the About dialog's "Plugins and licenses".
- VST3 ([vst3-compatibility.md](../vst3-compatibility.md)): the same helper hosts `.vst3` bundles behind the same protocol (`crates/plugin-host/src/vst3`, own host code on the `vst3` bindings crate; plugin ids `vst3.<class id>`, stepped parameters as whole steps, MIDI controllers through `IMidiMapping`, note expressions the plugin lists (`INoteExpressionController`) and polyphonic pressure from the ring's `EVENT_NOTE_EXPRESSION` (protocol 3, also played to CLAP note ports), state = component + controller chunks, `.vstpreset` files and program lists, `IPlugView` in the helper's X11 window, flushes with a short silent block):
  - The engine plan kinds stay `clap`/`clapFx`, and only the `format` tag (index, lock, Plugins page badge) tells the formats apart.
- The score's plugin sound namespace is `plugin/<alias>/<sound>`:
  - A plugin without presets is offered as `plugin/<slug>/default` (found by name only, after finished sounds, like presets measured silent)
  - A CLAP build is preferred over its VST3 twin for new sounds and measuring tools (analyzers, meters, scopes, tuners, A/B testers by feature or name — camelCase names split — and plugins whose scan found no audio output, `PluginMeasuringTools.ts`) are never offered (`PluginIndex.offered`; a song that names one still plays it, the Plugins page marks them)
  - Project plugin sounds carry a user `description` (Sound drawer **Name and describe…**, `PluginSoundNamer`, which writes the track's parameter macros into the saved sound) that `find_sounds source=plugin` searches first.
- Naming VST shows Steinberg's VST Compatible Logo (`VstCompatibleLogo`: Plugins page, About box) per the VST Usage Guidelines.
- `cargo run -p nodaw-plugin-host --release --example vst3_compat -- <list> <out>` is the compatibility harness.

### Heavy samplers and Windows plugins

- Heavy samplers and Windows plugins (the Windows plugin bridge is paused, see [platforms.md](platforms.md)): offline instrument streams settle before their first block (`src-tauri/src/plugin_host/settle.rs`: probe chords through the ring until the sound is steady and the helper's process tree reads no files and has no VST3 `IProgress` state-restore task (`Notice::Loading`) — background CPU (`/proc` minus the ring's audio time) only holds a sound that is not yet steady, known samplers stay calm for their 3 s window even while sounding — or silent and idle for the quiet window; an instrument in the realtime render mode settles without probe chords, silent blocks at real-time pace until it reads no files for its quiet window, its CPU not counted (`Probing`); then all notes off, the tails rendered away and a reset; a plugin answering no block past the maximum fails the render; about 38 ms per instance that loads nothing; bounded, 60 s by default, per plugin on the Plugins page through `plugins.set_settle`; heavy samplers known by vendor/name from `Loaded { name, vendor }`, protocol 4; protocol 5 adds `Notice::AudioThread`):
  - Live instances are watched (reads and `IProgress`; CPU only for heavy ones) and resync once the work stops only when notes started meanwhile are still held
  - Live telemetry `loading` drives the transport's "Loading samples in …" chip (`PluginLoadingChip`).
- Timeouts follow the plugin file and state size (`crates/plugin-ipc/src/timeouts.rs`; yabridge: load 120 s, scan 90 s; a heavy sampler's state restore 120 s; running instances keep theirs for editors and captures):
  - Yabridge bundles (`yabridge` inside `.vst3`/`.clap`/`.vst`, or the chainloader's `yabridge_version`, cached per binary) are scanned one after another, marked "Windows via yabridge" (`ScanReport.bridge`, `IndexedPlugin.bridged`), and the helper keeps `WINEPREFIX`, `WINELOADER`, `WINEDEBUG`, `WINEFSYNC`, `WINEESYNC`, `WINEDLLOVERRIDES` and `YABRIDGE_*` on Linux (`process::WINE_ALLOWLIST`), a bridged plugin's helper gets no session bus (yabridge would post a desktop notification per load), a native build wins the id over a bridged one, a bridged plugin is not offered beside a native twin in either format, and a bridged plugin's VST3 build is offered over its CLAP twin (yabridge's CLAP bridge hangs after a state restore), bridged presets are not measured in the background
  - The Plugins page says the user installs Wine and yabridge (NoDAW ships neither).
- Multi-output plugins play their main output.
- Plugins that crash in the CLAP offline render mode (Diva) are remembered with their file fingerprint (`plugin_host/render_modes.rs`, `<cache>/plugins/render-modes.json`; learned by the supervisor from a second offline-mode crash of the same file, the first being a session suspicion after which the render runs offline once more, forgotten after a realtime-mode crash) and render offline in the realtime mode from then on:
  - Offline renders run through `plugin_host::retrying`, which reruns a failed render at most twice while a plugin stopped in the offline mode meanwhile (stem batches, which report failures per stem, measure their failed stems again: `analyze_with_plugins`).
- Offline renders with plugins: offline instances stay warm after a render (`plugin_host/warm.rs`: idle ones only, reset like a seek, the plan's parameters on the first block, no second settle, controllers reset; at most 24 idle for 120 s, the longest idle one going once a second below 2 GiB available memory, never crashed, abandoned or tainted ones — a latching sound (`ClapPluginParams.latching`), a note outside C2..C7, another channel, a program change or raw MIDI taints; preset measurements forget theirs; playback instances are kept the same way after their song's graph is gone, at most 64 idle for 10 minutes, the longest idle one going once a second below 6 GiB available memory, never with an open editor, so switching back to a song finds its samplers loaded):
  - A helper starts only while the system keeps 1.5 GiB available beyond 512 MiB per helper still loading (`plugin_host/memory_gate.rs`: idle instances go first, an offline start waits up to 60 s, a playback one 5 s, then fails naming the free memory instead of the app aborting on its next allocation), plugin factories create plugin instruments side by side (a live claim picks a running instance by identity, the track's own first, under a lock held only for that pick) and plugin tracks render on the rayon pool, helpers start from one long-lived thread (`spawner.rs`: their parent-death SIGKILL follows the starting thread; on Windows every helper joins the app's kill-on-close job object, `process::contain`), and stem batches start plugin jobs first.
- `vst3_compat` lists keyswitches and times the settle (`|state=<file>`); results in [vst3-compatibility.md](../vst3-compatibility.md).

### Articulations and the plugin sound library

- Plugin instrument articulations and the plugin sound library: a project plugin sound may carry an articulation map (`PluginArticulationMap`: NoDAW name → keyswitch ± velocity/hold, CC, program change, channel route; `PluginArticulationMapCodec`, native `format/project/plugin_sounds.rs`), proposed from the plugin's VST3 keyswitches (`plugins.keyswitches`, running instance first; `Command::GetKeyswitches`), a Reaticulate `.reabank` bank (`src/Domain/Plugins`: `ReabankParser`, `ArticulationNameMatcher`, `ReabankMapBuilder`) or edited by hand (Sound drawer → plugin card → Articulations…):
  - `PluginArticulationResolver` switches plugin notes like pack instrument articulations (plan event `midi` for program changes and other channels, `ClapPluginParams.noteChannels` for routed notes; overlapping notes share one held keyswitch, seeks chase the switches in `engine/chase.rs`, VST3 program changes go through `IMidiMapping`), `write_tracks` leaves out unmapped techniques under `notApplied` (`PluginArticulationGuard`), `find_sounds`/`details` list the names.
- **Save to my library** keeps a plugin sound (state blob in `<app data>/plugin-library/`, entry in SQLite `plugin_library_sounds`, per-plugin default maps in `plugin_articulation_maps`) for every project: `find_sounds source=plugin` lists `plugin-library/<id>`, `set_sound` and the Sound picker copy it in (`PluginLibraryAssigner`, one Undo step):
  - The Plugins page lists and removes them.
- Recommended plugins include Decent Sampler, sfizz, Pianoteq and TONE3000/NAM with Linux notes.

### Pro samplers and container plugins

- Pro samplers and container plugins: Plugins → My plugin sounds → **Add SFZ instruments…** (`SfizzSoundImporter`, `plugins.library_pick_sfz`/`library_add_sfz`, `plugin_host/sfizz_sounds.rs`) makes every SFZ of a folder a sound of the sfizz VST3 without its editor — NoDAW writes sfizz's own state (component chunk version 5 as `SfizzVstState::store`, in the `NDV3` envelope in `nodaw-plugin-ipc::vst3_state`; checked against the real plugin by the manual `manual_sfizz_reads_the_state_nodaw_writes`), sfizz's volume from the instrument's measured level (`ReferenceLevel` on the flattened SFZ, `SfizzInstrument::open_flat`, clamped to −60..+6 dB), the SFZ's `sw_last`/`sw_label`/`sw_default` keyswitches as the articulation map (source `sfz`; a `label_ccN` named like an articulation, a guitar's `Muting`, switches it at 127 and the others send it back to 0) the role and tags in the description and the key range of its regions (`playableRange`: notes beyond move by octaves into it, as a pack instrument's):
  - Each entry remembers its file (`PluginLibrarySound.source`), so adding it again updates only that entry and a taken name gets a number
  - Native user packs stay the default way to play SFZ.
- **Capture sounds…** on a plugin card (`PluginCapturePanel`, `PluginLibraryCapture`, `plugins.snapshot_live`) saves one library sound after another from the plugin's window (state as it plays, the running plugin's keyswitches; the project untouched) for Kontakt, Decent Sampler and other closed containers.
- The studio overview names the user's plugin library by plugin and the agent points to these when an owned container has no saved sound.

### Free plugins installed on request

- Free plugins installed on request: the Plugins page's **Free plugins** installs a pinned catalog (`src-tauri/src/plugin_install/catalog.json`: Surge XT with its data, OB-Xf, Dexed, Six Sines, Dragonfly, LSP after its EULA, Chow Tape/BYOD/Centaur; official URL + sha256, `minGlibc`) by id only (`plugins.install`, resumable download with progress on `plugin-install://progress`, cancel, `plugins.uninstall`), unpacks zip/tar.gz/tar.xz/7z/deb data only with path and size checks (`plugin_install/unpack.rs`) into `<app data>/plugins/<id>/` with a `nodaw-install.json` record (only those are removable), always scanned:
  - **Add a downloaded file…** (`plugins.install_file`) installs the bundles of an archive from a gated vendor
  - `FreePluginInstaller` rescans after each change.
- Nothing is bundled; rolling or gated plugins stay links under Plugins worth trying.

CLAP and VST3® (see the last section) plugins are third-party native code. They load only in `nodaw-plugin-host`, one helper process per plugin instance, never in the app (the spike that measured it is `experiments/plugin-host`). This is the sidecar itself; engine integration, the project format, UI and agent tools are later tasks.

## Crates

| Crate                                                      | What                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/plugin-ipc` (`nodaw-plugin-ipc`)                   | The shared protocol and the parent side; no plugin code, no Tauri. `control`: JSON-line commands, replies and notices. `ring`: the shared-memory block ring. `wake`: futex (Linux) and named-event (Windows) wake-ups. `client`: spawn and supervise a helper, the disposable scan, the scan blocklist, orphan cleanup. |
| `crates/plugin-host` (`nodaw-plugin-host`)                 | The helper binary on `clack-host`/`clack-extensions` 0.2 (MIT/Apache-2.0).                                                                                                                                                                                                                                              |
| `crates/plugin-host/fixtures` (`nodaw-clap-fixtures`)      | Test plugins on `clack-plugin`: a tone instrument, gain and 64-frame delay effects, a crasher and a hanger.                                                                                                                                                                                                             |
| `crates/plugin-host/fixtures-vst3` (`nodaw-vst3-fixtures`) | Test VST3 plugins on the `vst3` bindings: a tone instrument with its own controller and a gain effect.                                                                                                                                                                                                                  |

All dependencies are permissive (MIT, Apache-2.0, ISC, Zlib, Unlicense); `pnpm notices` lists them.

## Modes

- **`nodaw-plugin-host scan <file.clap>`** prints a `ScanReport` as JSON and exits:
  - every plugin's id, name, vendor, version, features and kind (instrument, effect, note effect);
  - audio ports, note inputs, and parameters with their CLAP metadata (module, range, default, stepped/enum/hidden/automatable) and the text at min, default and max;
  - the presets its preset-discovery factory lists (plugin-internal and file locations, bounded crawl).

  The parent runs it in a disposable process with a timeout (`client::scan`); a crash or hang goes into a `Blocklist` keyed by path, size and modification time, so an updated plugin gets a new chance. A bundle (a VST3 or macOS folder) is fingerprinted by the relative path, size and modification time of every file in it, hashed in path order; a bundle that cannot be walked completely has no fingerprint and is never taken as unchanged.

- **`nodaw-plugin-host run`** hosts one instance:
  - **commands** (stdin) and **replies and notices** (stdout) are JSON lines;
  - **audio and events** go through the ring;
  - the helper's stderr is captured by the client as `Log` notices;
  - it dies with its parent: stdin closing ends it, and on Linux so does the parent-death signal.

## Control channel

Each command is `{"request": <n>, "command": …}` and gets exactly one `{"request": <n>, "reply": …}`; the client matches replies by id.

**Bounds.**

- A request's timeout covers the whole exchange. A writer thread owns the helper's stdin, so a helper that stopped reading (stopped, wedged, a full pipe) cannot block the caller past its deadline.
- `shutdown` asks, waits until the same deadline, then kills and reaps.
- Lines are at most 64 MiB on both sides; a longer line ends the channel.
- Command, answer and notice queues are bounded. A full notice queue drops new notices, and the helper sends only the latest value per parameter.

**Commands:**

- `load {path, pluginId, sampleRate, maxBlock, ring}` replies with latency, parameters, and the plugin's name and vendor;
- `activate`, `deactivate`;
- `setOffline` (CLAP `render`);
- `setState` / `getState` (base64 CLAP state);
- `loadPreset {file | key}` (`preset-load`);
- `setParam` (an event on the audio thread while active, a flush otherwise);
- `getParams`;
- `reset` (CLAP `reset` on the audio thread);
- `openGui` / `closeGui`;
- `getKeyswitches` (VST3 `IKeyswitchController`; empty for CLAP);
- `shutdown`.

**Notices:**

- `paramChanged` (a plugin's own output events, from `process` or a flush);
- `stateDirty`, `latencyChanged`, `tail`;
- `restarted {latency}` (after a `request_restart`);
- `paramsRescanned {params, values}` and `paramCleared {id}` (`params.rescan` / `params.clear`);
- `loading {loading}` (VST3 `IProgress`: background work such as samples after a state restore);
- `log` (the plugin's log extension, failed blocks and the helper's stderr).

## Ring

One mapped file per instance in `/dev/shm` (`nodaw-plugin-<app pid>-<n>`, 1.6 MB; the temp folder on other platforms) holds a header and 64 slots. A slot carries one block: its sequence number, absolute position, transport (tempo, beats, bar, time signature, playing), up to 256 events (note on/off with NoDAW note ids, parameter values, raw MIDI), stereo input and stereo output, up to 1 024 frames.

Ownership moves with an atomic state per slot: FREE/DONE → WRITING (the parent claims it by compare-and-swap) → REQUESTED → BUSY (the helper claims it by compare-and-swap) → DONE → FREE (the parent consumes it or reclaims a late result). Neither side touches a slot the other owns; neither side allocates or locks.

The types enforce the roles:

- **`RingProducer`** (parent) publishes, collects and resets through `&mut self`, and is not `Sync`.
- **`RingConsumer`** (helper audio thread) hands out at most one `Claimed` block at a time. `Claimed::view()` reborrows its private buffers for the claim borrow only: even copied input/event references or moved output references cannot survive finishing or dropping the claim, which hands the slot back. Mapping access borrows only a slot's atomic fields, never the whole slot while its plain buffers are being written.
- **`RingWaker`** lets the control thread wake or stop the audio thread.

Compile-fail doc tests (`cargo test -p nodaw-plugin-ipc --doc`, part of `pnpm check:rust`) cover sharing a producer, a second claim, and keeping output, input or event references after `finish`/drop. `tests/ring.rs` covers passing 20 000 blocks between threads intact and checks that a claimed slot is never republished. The extra borrow-escape cases and reviewer changes require a fresh developer check; the reviewer does not run Rust checks.

**Wake-ups.** Each platform sleeps on its own primitive (`crates/plugin-ipc/src/wake/`: `linux.rs`, `macos.rs`, `windows.rs`, behind one `Doorbell` per bell). A futex on Linux wakes the helper. Windows opens one named auto-reset event per bell in both processes, named after the ring file (`Local\nodaw-ring-<file>-request|done`, protocol 7; `WaitOnAddress` does not cross processes, and polling every 100 µs cost about 1 % of a core per idle helper). macOS 14.4 and later use `os_sync_wait_on_address` with its shared flag (looked up at run time); older macOS polls. On macOS the helper's control thread also sleeps through its slice until the stdin reader signals a run loop source (`main_loop::Waker`); with an editor open it turns the application's events every millisecond. An idle macOS helper costs about 0.5 % of a core.

**Playback** never waits: `publish` writes block N and rings the doorbell, `collect` takes an earlier block if it is DONE and otherwise returns false (the engine plays silence). Events of a block whose slot is still busy stay with the parent for the next block. The ring holds 341 ms of 256-frame blocks; the helper always processes the oldest request at its own absolute position, so it keeps the timeline through a stall shorter than the ring.

**Offline** renders use `wait_collect` without a deadline, with the plugin in the CLAP offline render mode.

## Host correctness

The helper implements the host side of:

| Extension       | Notes                                                                                                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `log`           | From the main thread a notice; from any other thread a fixed 32-slot queue (no allocation, no lock), drained by the control thread.                                                                                                                                                                    |
| `thread-check`  | The control thread is the main thread; the audio thread is marked.                                                                                                                                                                                                                                     |
| `params`        | `request_flush` and queued `setParam`s: an active plugin with no block coming is flushed on the audio thread, an inactive one on the main thread; output events come back as notices. `rescan` sends the new list and values; `clear` is a notice.                                                     |
| `state`         |                                                                                                                                                                                                                                                                                                        |
| `latency`       |                                                                                                                                                                                                                                                                                                        |
| `tail`          | Read on the audio thread.                                                                                                                                                                                                                                                                              |
| `audio-ports`   | Every port of a plugin gets buffers; the ring carries the main port. A mono output plays on both sides. Ports are read on every activation.                                                                                                                                                            |
| `note-ports`    | The first input that takes CLAP or MIDI, in its preferred dialect. CLAP keeps note ids; a MIDI input gets MIDI 1.0 note messages at the same offsets (velocity 1–127). Controllers and pitch bend go only to inputs that take MIDI. `scan` lists every input's dialects. A rescan restarts the plugin. |
| `render`        |                                                                                                                                                                                                                                                                                                        |
| `preset-load`   |                                                                                                                                                                                                                                                                                                        |
| `timer-support` | Clamped to 30 Hz.                                                                                                                                                                                                                                                                                      |

Extension pointers the audio thread calls (`tail`, `params.flush`) are queried once on the main thread when the plugin activates. Plugins built on older clap-helpers abort when `get_extension` comes from another thread (Odin 2's CLAP build).

`request_callback` runs on the control thread. `request_restart` deactivates and activates the plugin again, reading ports, the note input and latency anew; blocks published meanwhile wait in the ring. `posix-fd-support` is not offered yet: no tested plugin needed it. GUIs arrive with their own task.

**Realtime discipline.** On the audio thread the helper does not allocate:

- input events use a buffer sized for a full block plus a full parameter queue;
- output events go to a bounded sink that refuses pushes when full;
- failed blocks are counted, and the control thread reports them;
- logs use the fixed queue.

The helper's global allocator counts allocations while host code runs on the audio thread. Calls into the plugin are excluded, and host callbacks the plugin makes from there are included. The count reaches the parent as ring telemetry (`stats().audio_allocations`) and is tested to stay zero under an output-event flood, an audio-thread log and a failing block.

## Tests and checks

`cargo test -p nodaw-plugin-host` (15 tests on the fixtures) covers:

- scan, and a scan that crashes or hangs (blocklisted);
- parameters, state and preset round trips;
- note events at exact sample offsets;
- parameter changes while active, both queued and as ring events at an offset;
- reset;
- an effect's input, and latency and tail;
- a crashing plugin taking only its helper down;
- a hanging plugin killed at shutdown;
- a helper killed mid-processing, where publishing and collecting never wait;
- the helper exiting when its parent's channel closes;
- orphan ring cleanup;
- a MIDI-only instrument getting its notes as MIDI at their offsets;
- parameters and plugin flush requests served without blocks;
- restart, rescan and clear requests;
- no audio-thread allocation on an output-event flood, an audio-thread log or a failed block;
- a stopped helper with an 8 MB state: the request times out in time, shutdown kills and reaps it, and the ring is removed.

Fixtures: `org.nodaw.test.midi-tone` (MIDI-only note input) and `org.nodaw.test.callbacks` (a `command` parameter that triggers each callback).

`crates/plugin-ipc/tests/protocol.rs` keeps the envelope id apart from command fields.

Manual check with real plugins (Ubuntu, release build):

```sh
cargo build --release -p nodaw-plugin-host --example render
target/release/examples/render "<…>/Surge XT.clap" org.surge-synth-team.surge-xt out.wav --preset "<…>/Pads/MKS-70 Warm Pad.fxp"
target/release/examples/render /usr/lib/clap/DragonflyHallReverb.clap michaelwillis.dragonfly.hall out.wav --effect
```

| Plugin                          | Mode     | Load + activate | Late blocks / 1 500 | Callback max | Helper per 256-frame block |
| ------------------------------- | -------- | --------------- | ------------------- | ------------ | -------------------------- |
| Surge XT 1.3.4, MKS-70 Warm Pad | realtime | 45 ms           | 0                   | 37 µs        | 199 µs                     |
| Surge XT, Acidofil              | offline  | 45 ms           | 0                   | —            | 41 µs                      |
| Dragonfly Hall Reverb 3.2.10    | realtime | 5 ms            | 0                   | 51 µs        | 63 µs                      |
| LSP Compressor Stereo 1.2.27    | realtime | 17 ms           | 0                   | 46 µs        | 11 µs                      |

`scan` on Surge XT lists 775 parameters and 2 962 presets in about 1.1 s. Every run ended with a clean shutdown, no helper process and no ring file left.

## Engine integration

**Plan kinds.** `clap` (instrument) and `clapFx` (insert) take `ClapPluginParams` (`crates/dsp/src/plugin.rs`, ts-rs):

- `pluginId`, `version`, `file`;
- `stateRef` (the SHA-256 of a CLAP state blob the app registered with the plugin host). It is authoritative: when present, the `preset` (`{file | key}`) is only provenance and is not loaded;
- `params` (CLAP id → value);
- `gainDb` (inserts; instruments use the plan's `gainDb`);
- `node` (`track:<id>` or `track:<id>/insert:<n>`, for telemetry).

Validation is structural. Blobs never travel in the plan; a `stateRef` the host does not hold fails the instance (offline: the render).

In builds without the app's host (wasm, `dev:web`, plain engine tests) a `clap` track plays silence and a `clapFx` insert passes its input, each reported as a substitution. The compiler's role-default fallback and `plugin-unavailable` song warning arrive with the score syntax.

**Instances and proxies** (`src-tauri/src/plugin_host`). `plugin_host::wrap(factories, &plugins(), mode)` adds both kinds to any `EngineFactories` and delegates every other kind (`@frozen/…` stems load from the frozen store):

- playback uses `Mode::Live`;
- song, stem, loop, game, REAPER, DAWproject, collect and SFX exports, `listen`, the auto-mix stem measurement and freeze use `Mode::Offline`.

**The hub** (`PluginHub`):

- **Spawning.** It starts one helper per instance off the audio thread, in this order: load, then state _or_ preset, then baseline values, then plan parameters, the CLAP render mode, activate, and finally latency and tail (`getInfo`).
- **Instance limit.** A place under the limit (64) is reserved before the spawn and comes back with the instance or on any failure.
- **Reuse.** A live plan with the same plugin, file and state (or loaded preset) is offered the running instance.
- **Preparing never changes a playing instance.**

**Handover** (`proxy.rs`):

- **Ownership moves on the audio thread**, when the new graph actually plays (its swap seek or first block). A prepared graph that is dropped or fails never touches the instance.
- **Parameters.** The new owner sends the values that differ from what the plugin has: the plan's own values over the baseline, so a parameter the plan stops setting returns to the state's value.
- **No reset.** The plugin keeps sounding; the chase confirms held notes, and the ones it does not confirm are released.
- **No gap.** The engine renders the new graph first during the 10 ms crossfade, and the fading graph plays the owner's block back.
- **A seek by the owner resets the plugin.**

**Lock-free audio side.**

- Only the owning graph's audio thread enters an instance's stream, through an atomic entry flag. If two engines ever race (a device change), the loser counts missed blocks and retains note/control events in a preallocated queue. The latest seek supersedes the old timeline and is applied before replaying subsequent chase/events. If this recovery queue itself overflows, its uncertain batch is discarded and voices are reset on recovery, so a lost NoteOff cannot leave a voice hanging.
- Telemetry and the supervisor read atomics only.
- **Unique note ids.** NoDAW note ids (`u64`) map to unique CLAP note ids through a fixed table of 512 held notes. A note that finds the table full is not started (counted), so it can never miss its note-off; a note-off for a note that is not held is dropped.
- **Overflow.** A block carries at most 256 events and the rest move to the next block. A full queue (4 096) switches to a resync: plugin reset, then held notes and every parameter value sent again. No voice can hang; the overflow is counted.

**Render path.**

- Each engine block publishes its request and plays the helper's results out of a FIFO that delays the stream by exactly the stream's latency, whatever the block size; published blocks are collected in order, each only when its frames are due.
- Offline the latency is one engine block (`LATENCY_FRAMES`, 256). Live it covers a whole device callback (`note_callback_frames`, rounded up to 128 frames, only ever raised): a callback renders several engine blocks back to back — WASAPI's 480 frames are 256 + 224, and its first callbacks ask for the whole device buffer — and a block collected in the callback that published it leaves the helper no time (on Windows 40 % of plugin blocks were late, heard as crackle). A live stream takes a larger latency at once with that much silence, and its proxy asks for a rebuild with the new compensation.
- `latency_frames()` reports that delay plus the plugin latency the graph was built with; telemetry shows the delay as `pipeline`.
- **Live never waits:** a late block is silence and a miss.
- **Offline waits for every block** as long as the helper lives. There is no deadline; the render's cancel flag reaches the wait through `nodaw_dsp::offline::cancel_scope`.
- Note ids, CCs (as MIDI) and pitch bend (±2 semitones) travel at their offsets.
- Instruments _and inserts_ (track, bus, master) get the timeline frame on seek, loop and swap (`Instrument::seek`, `Effect::seek`), so their transport position is right.
- The transport follows the plan's tempo map (`Instrument::set_tempo_map`, `Effect::set_tempo_map` → `plugin_host/tempo.rs`): each block carries the tempo and the beats at its first frame, so a tempo-synced delay or arpeggiator follows a slower section; an instrument held while the transport stands (an open plugin window keeps the engine running) reports `playing` off, so host-synced sequencers stop. The bar and the time signature come from the plan's meters (`TempoMap.meters`, written by the compiler when any section is not in 4/4; ring protocol 8 carries `bar_start`, `bar` and the meter): a step sequencer counts a 6/8 song's bars, a 3/4 bridge included.
- Instruments and inserts receive the plan tempo through `set_tempo`.
- Plugin tracks are tolerance tier and stay out of the exact-parity fixtures.

**Failures are visible.**

- **Live:** a dead helper silences its track (an insert passes its input), and the app and the other tracks keep playing.
- **Offline:** an unavailable plugin (its stand-in carries the reason) or a crash fails the render (`Instrument::failure`/`Effect::failure`, checked by the offline renderer, the stem and loop exports and the analysis renders: `OfflineError::Failed`). It never finishes with silence.
- Three crashes of a plugin in playback in a session stop it from loading until `plugins.reload {pluginId}`. A crash in an offline render fails that render alone and is not counted.

**Supervisor.** A thread drains every helper's notices every 20 ms, so the bounded queues never fill:

- latency, tail, parameter changes and rescans update the instance's atomics and parameter table;
- logs and state-dirty flags are kept for diagnostics;
- a helper that exited is marked crashed, counted against the plugin when it played live, and, when it crashed in the CLAP offline render mode, remembered for that mode (below).

A latency that changes while the graph plays makes the proxy ask for a rebuild (`needs_rebuild`). The playback service's compaction then swaps in a graph built from the same plan with the new compensation.

**Telemetry.** Playback telemetry carries one line per instance:

- `instance`, `pluginId`, `node`;
- blocks, misses, crashed, latency, the helper's CPU percentage;
- overflows, dropped notes;
- a throttled `warning` (a crash once, late blocks at most once a second, also logged).

The song export result lists `pluginTracks`.

**Freeze.** `plugins.freeze_track {plan, trackId}` (cancelable with `plugins.cancel_freeze {trackId}`) works in this order:

1. **Check the plan.** It validates the plan, bounds its length (30 minutes) and runs at most two freezes at once, all before anything is hashed, spawned or allocated.
2. **Render.** It renders the track's instrument offline (its inserts, sends and mix stay live), takes the proxy delay off and streams the result to a temporary WAV.
3. **Commit.** It flushes, syncs and renames the file to `<app cache>/frozen/<hash>.wav` (keyed by format, instrument without its node, track events, tempo and length).

A failure or a cancel writes nothing. A cache hit is checked first (format, length, last sample), and a damaged file is rendered again.

The `stem` instrument (`crates/dsp/src/stem.rs`) plays `@frozen/<hash>.wav`:

- the store decodes it when a graph that uses it is prepared;
- graphs share it through weak references, and the memory goes with the last graph that plays it;
- at most two hours of stems are held at once.

A frozen track plays exactly what the plugin rendered (tested bit for bit on a 71-second track).

**Helper binary.** `NODAW_PLUGIN_HOST`, else `nodaw-plugin-host` next to the app binary or one folder up. Dev builds get it with the workspace (`cargo build -p nodaw-plugin-host`); the release task bundles it as a sidecar.

**Tests** (`src-tauri/src/plugin_host/tests.rs`, fixture plugins):

- **Timing:** notes start and end on their frames, and a plugin track (proxy delay plus a 64-frame plugin latency) lines up with a native track to the frame.
- **Seek and loop** leave no stuck notes.
- **Crash or hang:** the engine (slowest block under 50 ms) and the native track keep running; misses, crash state, node and a warning show in telemetry.
- **Parameter-only swap through `Engine::swap`:**
  - a dropped preparation changes nothing;
  - preparing does not touch the playing instance;
  - no dip during the handover;
  - the new value survives the swap's seek.
- **Note ids and overflow:**
  - ids 1 and 0x8000_0001 on one key stay separate notes;
  - a block of 6 600 notes overflows queue and table, counted, with no voice left hanging, while another thread polls telemetry.
- **State:** a registered 5 KB state with a checksum loads and wins over its origin preset; a refused or unregistered state fails the render.
- **Offline failures:**
  - an unavailable plugin, a crash mid-render and a crashing freeze fail, and the freeze writes nothing;
  - a hanging plugin waits until the render is canceled (ends within 3 s).
- **Latency change** after a plugin restart asks for a rebuild, and the rebuilt graph compensates 256 + 128 frames. The plugin's own parameter change arrives through the supervisor.
- **Insert position:** a track insert and a master insert see the transport position after a seek to 48 000.
- **Instance limit:** six parallel preparations at a limit of two start exactly two, and the places come back.
- **Freeze refusals:** an over-long or invalid plan is refused before any helper starts.
- **Freeze round trip:**
  - a 71-second freeze plays back bit for bit, is held while a graph plays it and released after;
  - it is reused after a reopen without the plugin;
  - it is rendered again after being truncated;
  - a canceled freeze leaves no file.

`crates/dsp/tests/plugin_kinds.rs` covers the host-less stand-ins, plan errors, the state bound and a stem following seeks.

Manual check with Surge XT (`cargo test -p nodaw --lib manual_real_plugin -- --ignored --nocapture` with `NODAW_MANUAL_CLAP`, `NODAW_MANUAL_CLAP_ID` and `NODAW_MANUAL_PRESET`; MKS-70 Warm Pad, 8 s of chords):

- **Live at real-time pace:** prepare 109 ms, 1 500 blocks, 0 misses, slowest engine block 135 µs, helper CPU 3.7 %.
- **Offline export:** 9 s with the tail, the same level.

## Score and project format

**Score.**

- **Alias.** `plugin <alias> = <clap id>` declares a project-local alias (`plugin surge = org.surge-synth-team.surge-xt`).
- **Track sound.** `track lead sound=plugin/<alias>/<sound> role=lead` plays a project plugin sound.
- **Plugin parameter macros.** `macro lead.cutoff = sound.param:<id> range=0..1 default=0.4` sets one plugin parameter by its CLAP id, and only on a plugin track.
- **Commands.** `setPlugin`/`removePlugin` edit the aliases; an alias a track still uses cannot be removed.

The score still decides audio: which sound a track plays, its macros and its mix.

**Project plugin sounds.** Each sound is stored as `plugins/<alias>/<sound>.json`: `{ pluginId, pluginVersion, origin: { file, key } | null, params: { "<id>": value }, stateSha256 }`.

- **The snapshot is authoritative.** A state snapshot is always stored: after a preset load and after every accepted change.
  - The snapshot is what loads; the origin preset is provenance only.
  - The parameter overrides are kept beside it for search, display and editing.
- **Content-addressed blobs.** Blobs live in `plugin-states/<sha256>.state`. The reader checks every name against the content and refuses a blob no sound uses, a missing one and oversize ones (12 MiB each, 64 MiB per project).
- **Parameters-only fallback.** A plugin without the CLAP state extension keeps parameters only (`stateSha256: null`): the sound stores every captured parameter value, not just the overrides, so it comes back without the origin preset. The Sound drawer says "Parameters only". A plugin that has the extension but fails to save fails the capture; it never becomes parameters-only silently.
- **Unverified files.** A saved state may point at files outside the project (samples, wavetables); they are not checked, and the Sound drawer says so.
- **Optional metadata.** CLAP leaves a plugin's version and vendor optional (Dragonfly reports `version = ""`) and Surge lists file presets with an empty load key: the lock, the sound file and the native reader accept empty values (bounded, no control characters).
- **Plans name states by hash** (`ClapPluginParams.stateRef`). The app registers blobs with the plugin host (`plugins.register_states`, replaced when a project opens), so blobs never travel inside a plan.
- **Capture.** `plugins.capture_sound` loads the plugin in a disposable helper, applies the state or origin preset and the parameters (only ids the plugin lists), and returns and registers the new snapshot.
- **The project it belongs to.** A capture or freeze stamps the open project (id and asset epoch, which changes on every open, new and close) and checks the stamp before it stores a blob or commits; a result that arrives after another project opened is refused. The score revision alone is not enough: two projects can hold the same score. A freeze is also refused when the track's fingerprint changed while it rendered.

**Undo.**

- Plugin sounds, the plugin lock and freezes are part of the project model, so every change is one Undo snapshot.
- `PluginSoundService.commit` puts a sound in together with the score commands that use it as one step (`ScoreTransactionOptions.projectEdit`).
- Blobs are immutable, so Undo only moves a hash.

**Lock and installed plugins.**

- **Installed plugins.** `plugins.scan_reports` scans the CLAP folders (`CLAP_PATH`, `NODAW_CLAP_PATH` and the platform folders) in disposable helpers. Reports are cached by path, size and modification time; a crash or hang blocklists the file until it changes. A cached report is returned only for the file as it is now: a changed file whose scan fails is never served from its old success, and a blocklisted file's last known plugins come back marked `blocklisted: <reason>` (status in the plugin index, never offered).
- **The lock** `plugins: [{ id, version, vendor, name, format: "clap" }]` follows the score like the pack lock (`ProjectPluginLocks`). A plugin that is not installed keeps its earlier entry, so the warning can name it.

**Missing plugin.**

- The track keeps its notes and plays its role default, with a `missing-plugin` warning naming the plugin, its vendor and version.
- If the track has a frozen stem whose fingerprint still matches (the plugin sound, its parameters, the track's performed events and the timing), the stem plays instead, and the warning says so.

**Freeze.** The Sound drawer's Plugin card does an instrument freeze: the plugin's output before its plan gain and the track's inserts, sends, sidechain and compensation. The compiler gives the stem that stands in the same role gain the plugin had, so the gain applies once (it is not part of the stem's hash or fingerprint).

- It stands in for a missing instrument only, never for a missing plugin effect, and the card says so.
- Freezes are recorded in the manifest (`frozen: [{ track, hash, fingerprint, frames }]`) and embedded as 24-bit FLAC `frozen/<hash>.flac` unless the project setting `settings.portable` is `small`.
- **Open.** Opening a project puts an embedded stem back into the app's frozen cache. The FLAC is decoded with a frame counter and published only at the declared length; a cached copy of another length is a miss and stays until a valid import replaces it.
- **Collect.** Collect rewrites the copied project with every frozen stem inside, and warns about plugin tracks without one.
- **DAWproject and REAPER exports** render plugin tracks as audio stems plus MIDI, as every track.
- **Recovery** snapshots carry plugin sounds and their snapshots, but not stems (the cache keeps them).

**Tests.**

- **Score:** `ScorePluginParser`, plugin command validators.
- **Project files:** `PluginSoundCodec` and the serializer round trip.
- **Compiler** (`PluginTrackResolver`):
  - an installed plugin;
  - a missing plugin, with the role default and the warning;
  - a matching and a stale frozen stem;
  - the preset used only without a state.
- **`PluginSoundService`:** one Undo step for a sound and its track, Undo/Redo across a state capture, save and reopen to the same plan hash with only the referenced snapshot written.
- **Sound drawer** Plugin card.
- **`src-tauri/tests/plugin_format.rs`:** valid containers, and every refusal (unused, missing, mismatched or oversized states, undeclared or non-FLAC stems, bad names, unknown fields).
- **Plugin host tests** (`captures_follow_presets_and_changes`, `frozen_stems_travel_in_the_project_file`, `installed_plugins_come_from_cached_scans`), against the fixtures.

## Plugin presets for the agent

**Index.** `plugins.scan_reports` returns the cached scan of every CLAP file
(plugins with their parameters, presets from the preset-discovery factory with
features, creators and description). `PluginIndexBuilder` turns it into the
plugin index: a score alias per plugin (`surge-xt`), a preset id
`plugin/<plugin>/<preset>` (slugged, unique, the same for the same files), a
category from the preset's folder (or first feature), tags from features and
folders, and a role from `PluginRoleKeywords.ts` (first match in the order
drums, bass, arp, pad, lead, keys, fx; `null` when nothing matches). The index
lives in memory (`PluginIndex`) and in the derived SQLite tables
`plugin_index_plugins` / `plugin_index_presets`, so it is there at start before
the scan answers; a rescan keeps the measurements of presets still present.

**Measurement.** `PresetFingerprinter` measures unmeasured instrument presets
in the background: two at a time (the host runs them at low
priority and holds them while playback is busy), none starting
while the song plays (engine telemetry `playing`), a pause (500 ms) after each.
`PresetMeasureQueue` decides the order: presets `find_sounds` just showed the
agent first, then one preset of each plugin and category in turn, so the
first hour covers every kind of sound of every plugin. A preset whose render
the plugin crashes or hangs on, or refuses to load, is stored with the plugin
version (`plugin_index_presets.failure_json`, migration 2;
`PresetMeasureConfig.ts` lists those errors — the instance limit or a helper
that did not start only count for the session) and neither measured again nor
offered for new sounds until the plugin version changes or the user presses
**Measure again** on the Plugins page, which shows per plugin `N presets · M measured · K could not be
measured · measuring…`. A plugin failing three times in a row waits for the
next session. `stop` cancels the renders in flight (`plugins.cancel_measure`
with the job id; the render stops even while the plugin hangs) and drops a
result that still arrives. `plugins.describe_sound` renders the standard phrase (C4 held
for one second, two seconds rendered) offline and returns loudness, spectral
centroid, attack time, sustain level, stereo width, noisiness and crest.
`PluginSoundWords.ts` maps request words (bright, dark, short, pluck, wide,
slow…) to those numbers; search adds or subtracts for each word the
measurement confirms or contradicts. CLAP text embeddings were left out: names,
folders and the measurement already answer the requests below.

**Tools.** `find_sounds` returns compact candidates (`id`, `tier`,
`source`, an `about` of at most ten words, articulations, a kit's lanes) in
quality order, 16 by default and 60 at most, with a count per tier in the
summary and further pages (`page=2`); `verbose: true` returns full entries —
for presets `role`, `category`, `tags`, `character` words once measured, and
`macros`: the controls set_sound would propose, `macrosChecked: false`.
Without a source, plugin sounds and the library rank in one list in quality
order (next section). A page is varied (`SoundChoicePager`): each
diversity group — prepared sounds and marked plugins, recordings, modeled,
plugin presets, General MIDI, synths, the rest — fills up to its quota
(`FindSoundsConfig.ts`, 6/6/3/4/2/3/2 of 16) in quality order before the
remaining places go to the next best sounds, and numbered presets of one
plugin measured with the same character (`Pad 1`/`Pad 2`) fold into the first
(library sounds and unmeasured presets never fold). An effect request takes
the best sounds without quotas. Up to 400 plugin presets rank beside the
library per search, the same for every page; a count that reaches the bound
reads "at least". `page` goes up to 50.
`details: true` with `sound=<preset or project plugin sound>` loads that one
sound in a disposable helper and lists at most 40 automatable parameters,
proposed controls first, with the values and display texts it has once
loaded; nothing is stored. `set_sound preset=plugin/<plugin>/<preset>` declares the
plugin alias when the score lacks it, captures the preset as a project plugin
sound, proposes macros — the plugin's own macro parameters first
(`M1: Wobble` → `wobble`, unassigned ones `macro1`…), then well-known controls
by name (cutoff → `brightness`, resonance, amp attack/release, drive, reverb
mix → `space`, volume → `level`), at most eight — and keeps only those whose
full range moves the phrase by at least 1 dB (`plugins.macro_audibility`). The
sound, the alias, the track change and the macros are one Undo step. The
previous plugin node's `sound.param:`/`chain.param:` controls are removed
(their ids and defaults belong to the old sound), the names of the track's
other controls are kept (an effect never takes an instrument or mix macro's
name; a clash gets a number, `brightness2`), and every entry of one call sees
the changes the earlier ones prepared. `chain.param:<id>` macros count as
active only on a track whose chain is a plugin effect. An effect
plugin's preset goes into the track's chain: `chain=plugin/<alias>/<sound>` is a
`clapFx` insert in front of the role chain, its macros target
`chain.param:<id>`, and a missing effect plugin leaves the track dry with a
warning (a freeze never restores an effect).

**Twin builds.** A plugin installed as CLAP and VST3 is offered once, as its
CLAP build, but the presets only the VST3 build has stay offered
under it and load through the VST3 build (`PluginTwinPresets`):
Dexed keeps its 64 programs in its VST3 build and one preset in its CLAP build.
A preset both builds have comes from the CLAP build; a bridged build never
lends presets.

**Presets the plugin crashes on.** Surge XT 1.3.4 crashes (SIGSEGV in
`SurgeStorage::note_to_pitch_ignoring_tuning` from the SVF coefficient code)
on the first note of `Dan Maurer/Rhythms/Lanes`, `Pick Me` and `Pick Me Minor
Arp`, with any transport and whether the preset loads before or after
activation; other presets of the same folder play. It is the plugin's fault:
the measurement records the failure and the presets are not offered.
`cargo run -p nodaw-plugin-host --example render` prints the helper's notices
and exit status. The helper does not ask a CLAP
plugin for its latency before activation (`GetInfo` after `Activate` tells it).

**Unknown parameters.** The host sends a plugin only parameter ids it lists
(at spawn, on ownership changes and in captures): Surge XT aborts on an unknown
id.

**Cost (Surge XT 1.3, Linux, one core).** `describe_sound` 65–90 ms per preset
(a fresh helper per render), so the 2,949 factory presets take about 4 minutes
of render time plus the pauses, in the background. One audibility probe is two
renders, about 120 ms; the eight proposals of a `set_sound` cost about one
second.

**Surge XT check** (index built from the real scan: 2,949 presets; roles: keys
818, pad 564, bass 433, lead 390, drums 347, fx 218, arp 114, none 65):

| Request                   | Top results                                                           |
| ------------------------- | --------------------------------------------------------------------- |
| warm pad (role pad)       | pad-another-warm, warm-pad, pad-new-age, thicc-pad, af-brassy-pad     |
| deep sub bass (role bass) | bass-deep-jungler, bass-deep-stack, acid-funk-bass, asym-bass         |
| acid bass                 | acid-funk-bass, asym-bass, big-fat-combinator-bass, character-bass    |
| bright lead (role lead)   | af-brassy-lead, agressve-brass-lead, big-bright-bells, classic-lead-1 |
| plucky arp                | arp-calc, arp-chording, arp-demon-power, cinematic-arp                |
| electric piano            | dx-electric-piano, fm-piano-1, fm-piano-2, fm-piano-3                 |
| evolving atmosphere       | alias-digital-atmosphere-4, ik-resonant-atmosphere-1/2, 5th-harmonics |
| supersaw                  | 96-osc-supersaw, alias-supersaw-bass-4, jp8k-supersaw                 |
| bell                      | bell-clangy, bell-labs, bell-tap, bell-tower                          |
| riser fx (role fx)        | fm-riser, fx-boom, fx-desperation, fx-discharge                       |

These rankings are by name, folder and role only (the eval host measures
nothing); in the app the background measurement refines words such as bright,
plucky or wide.

**Eval.** `NODAW_EVAL_PLUGINS=<saved scan JSON>` gives the agent eval a plugin
index and runs the `plugins` group (`plugin-sounds`); node hosts no plugins,
so captures keep parameters only and every proposed macro counts as audible.

## Sound choice by quality

**Order.** `find_sounds` ranks every candidate — library presets and plugin
sounds alike — by what the sound is (instrument nouns, variants, role, effect
family; `SoundSearchRanker`) and then by one quality order
(`SoundQualityOrder.ts`): sounds the user prepared (project plugin sounds and
`plugin-library/<id>`), plugins the user marked professional, then good, the
other plugin sounds of the requested kind of instrument (plugins play
finished, serious instruments), curated recordings and the user's own
libraries, modeled instruments, sampler presets and sounds of plugins known
for other instruments, General MIDI, built-in synths, plugins the user marked
basic, General MIDI imitations of synths, and a plugin's unfinished `default`
or a preset measured silent last. An electronic request (synth, 808,
techno…) puts every plugin before the built-in synths and keeps recordings
after them. With no words the order alone decides (`SoundQualitySearch`).
Each result's `tier` says what it is (`prepared`, `plugin`, `recording`,
`user`, `modelled`, `gm`, `synth`, `unfinished`, `effect`): every finished
plugin sound reads `plugin`, like a library sound, and carries `rated` when
the user marked its plugin; `effect` is an effect preset, ranked after every
instrument unless the request asks for effects. `find_sounds track=<id>`
(prepared sounds of the role first), the Sound picker's plugin list
(`PluginPresetSearch`; its library list keeps the library's own tier order)
and `make_template` (`betterSounds`: the first prepared, plugin, recorded or
modeled sound of the same character and role above a card's suggestion;
never a plugin for a kit track) use the same order.

**What a plugin is.** `PluginProductCatalog.ts` lists known products by
stable id first (CLAP id, `vst3.<class id>`) and by normalized vendor plus
product name otherwise (a name may carry version or edition words: `Pianoteq
8 STAGE`; never brand words alone). The catalog says what a product is, never
how good it is: `instrumentKinds` (piano, epiano, organ, synth-poly,
synth-bass, synth-lead, pad, orchestral-strings, brass, woodwinds, mallets,
guitar, bass-guitar, drums-acoustic, drums-electronic, world, fx),
`container` (a sampler whose sound is the library it loads: no kinds) and
`presetsAreFinished`. A plugin the catalog does not know gets the kinds its
name names (`PluginKindGuess` over `PluginNameKindsConfig.ts`: two-word names
such as "electric piano" first, then instrument and family words — "Grand
Piano" plays piano, "Bass" synth bass and bass guitar; camelCase and
letter-digit runs split), else none; its presets count as finished.

**The user's choices.** How good a plugin is stays the user's own mark, not a
judgment of NoDAW's: the model knows most plugins by their names. Each
plugin card on the Plugins page shows every choice in view (no menus): the
mark (none, basic, good, professional, drawn as stars), the kinds of
instrument it plays as chips with their own drawings — all on, a click turns
one off — and, for an instrument, how long it may load its samples. They are
stored in the `plugins` preference under `quality` (`{ quality?,
disabledKinds? }` per plugin id) and resolved by `PluginIndex.profile`
(`PluginProductResolver`). A card's tile shows what the plugin plays: a synth
of several kinds its synth, any other instrument the first kind it is known
for, a sampler a shelf, an unknown instrument a keyboard.

**Kind fit.** `PluginKindFit` reads the kinds a request asks for: instrument
nouns first (`electric piano` is an electric piano, `bass` a bass guitar or
synth bass), else the roles; an electronic request keeps the electronic kinds
(`synth brass` asks a synth). Unmarked, a plugin's sound stands above the
recordings when its kinds fit or nobody knows them: Pianoteq does for a
piano, Surge XT's "Piano Bell" stands after the recorded piano. A plugin is
left out of a request for a kind the user turned off for it — of the
requested kinds, those it is known to play (all of them when it is unknown)
must keep one switched on — unless the request names the plugin. The roles
`keys` and `bass` name the played instruments, so a synth outranks a
recorded piano or bass guitar only for an electronic request; a role-less
preset of a specialized plugin plays the roles of its kinds, and a prepared
sound fits any role. A specialized plugin (at most two kinds) gives its
finished presets its instrument nouns when their own words name none — two
kinds only the nouns both share (`PluginKindNouns`: a Pianoteq preset named
after a hall is a piano; Keyscape's presets are pianos, not rhodes) — and a
prepared sound is also found by the nouns of its description.

**Overview.** The studio overview names the plugins the user marked, as the
user's view (`- the user marks these plugins professional: Surge XT,
Pianoteq`; good and basic on their own lines), so the model knows them before
it searches.

**Eval.** The `quality` group runs five requests (piano ballad, synthwave,
trap, orchestral cue, funk band) against a fixture index — a piano
plugin, Surge XT and an unknown synth, no binaries — and records the chosen
sounds against expected and forbidden patterns (`qualityCheck`).

## Plugin manager, editors and live capture

**Plugins page** (navigation rail → Plugins; `PluginManager`, `PluginsPage`):
the first-use notice (plugins are third-party code; NoDAW isolates them in a
helper process but does not vet them), scan locations (the platform's standard
CLAP folders from `plugins.locations`, folders the user adds with the native
picker `plugins.pick_folder` — granted natively when picked and kept in
`<app data>/plugin-folders.json` (`FolderGrants`; `plugins.folders`
lists them, `plugins.remove_folder` takes one back): a scan runs plugin code, so
`plugins.scan_reports` walks the standard, installed and granted folders and
never a folder the webview names), **Scan again**
with progress (`scanProgress` plugin events), the installed plugins with name,
vendor, version, kind, status, preset count and how many are measured, a
filter, a switch per plugin (a switched-off plugin stays in the index, is never
offered and plays as missing), blocklisted and failed files with their reason
and **Retry** (`plugins.retry_blocked`) — a file whose very first scan fails
appears too, as a row named after the file (`ScanReport.error`, index id
`file:<name>`), since it has no plugin descriptor yet, and free plugins worth trying with links to
their authors' pages (`RecommendedPlugins.ts`; NoDAW downloads nothing).

**Editor windows** (`crates/plugin-host/src/editor.rs`): `OpenGui { title }`
asks the plugin for a floating window; when it can only embed (Surge XT and most
Linux plugins), the helper opens an X11 window of its own — XWayland under
Wayland — titled "<track> — <plugin>", the plugin embeds into it, user resizes
go through `adjust_size`/`set_size`, plugin resize requests resize the window,
and closing it (or the plugin's `gui.closed`) destroys the GUI and sends
`Notice::GuiClosed`. Plugin GUIs get their file descriptors served
(`posix-fd-support`) and timers on the helper's control loop. Embedding on
macOS and Windows is not implemented yet (floating plugins work there). The app
opens an editor on the instance playback runs (`plugins.open_editor` with the
node `track:<id>` or `track:<id>/insert:chain`).

**Live capture** (`PluginEditorSessions`, `plugins.capture_live`): parameter
changes and `state.mark_dirty` from an open editor are logged per instance and
sent to the webview as `edited` events; after 500 ms without one, the edits are
read from the running plugin and written into the track's project plugin sound
as one Undo step — overrides for the parameters that changed, plus a new state
blob when the plugin marked its state dirty. A capture with a new state moves
the instance's identity and baseline to it, so the plan that names it keeps the
same instance and window; a parameter-only capture leaves the baseline on the
saved state, so an Undo that drops the overrides plays that state's values
again. Undo of an override plays the previous value on
the running plugin at the next processed block; Undo of a state restarts the
plugin on the earlier state, which closes its window. Closing an editor always
reads the plugin's state (`capture_live` with `closing`) and keeps it when it
differs from the state the instance plays: some plugins change settings in
their own window without marking the state dirty (SWAM's expression MIDI
mapping), and offline renders start new instances from the saved state.

**Generic parameter view** (Sound drawer → plugin card → Parameters;
`PluginParameterEditor`): every automatable parameter, searchable, with its
value and display text; a slider change is a parameter override of the sound
(one Undo step; a stepped parameter — an on/off switch, a mode — moves in
whole steps) that the running plugin plays without restarting. Overrides
win over what a disposable instance reports, because some plugins (Surge XT)
apply parameters only when they next process audio.

**Expression controller** (Sound drawer → plugin card → Expression;
`set_sound` `expression {cc, fine}`; `PluginExpressionEditor`): the MIDI
controller a plugin instrument gets the score's expression curve on, kept on
the project plugin sound (`expression`, absent = CC11 7-bit, one Undo step).
`PerformanceControlMapper` moves CC11 to that controller; `fine` sends each
point as a 14-bit pair, the coarse value on the CC and the fine one on CC+32
right after it (CC 1–31), from the curve's unrounded value — breath-modelled
instruments set to 14-bit expression (SWAM) ignore a lone coarse controller.

**Track indicators:** a plugin badge on track headers, the plugin card's CPU
and missed deadlines from the engine telemetry (`EngineTelemetry.plugins`), a
crash banner with **Reload plugin**, the freeze, and a card for a plugin effect
chain. **Plugin presets** can also be picked by hand in the Sound drawer
(`PluginTrackAssigner`, the same capture and audible macros as `set_sound`).
**Missing plugins:** the status bar's missing-plugin warnings carry **Turn on**
for a switched-off plugin, **Find plugin…** (the Plugins page) and
**Replace sound** (selects the track for the Sound drawer).

## VST3 hosting

VST3 plugins load in the same helper, behind the same protocol, ring, engine
proxies, project format, index, UI and agent tools: a `.vst3` bundle is
scanned and hosted by the helper's VST3 backend (`crates/plugin-host/src/vst3`),
anything else as CLAP (`session::is_vst3`). Nothing outside the helper knows
the format except the `format` tag (`PluginInfo.format`, the index's
`plugin_index_plugins.format`, the project's plugin lock) and the Plugins
page's badge. The plan kinds stay `clap`/`clapFx`; they name "a plugin in the
helper".

**Bindings, not a host library.** The `vst3` crate (coupler-rs, MIT/Apache-2.0)
supplies only bindings generated from the VST 3 SDK headers (the SDK itself is
MIT since 3.8). The host side is ours: bundle loading (`module.rs`:
`Contents/<arch>-linux/<name>.so` with `ModuleEntry(handle)`/`ModuleExit`,
`Contents/x86_64-win/<name>.vst3` with `InitDll`/`ExitDll`; macOS bundles run
`bundleEntry(CFBundleRef)`/`bundleExit` on the bundle's own `CFBundle`
(`core-foundation`, kept alive as long as the module; the executable is the one
`Info.plist` names), verified with Dexed, Odin 2, sfizz, TDR Nova/Kotelnikov and
Sitala, scanned and rendered through `examples/render`), the
component/controller pair (`instance.rs`: created and initialized with the
host context, a separate controller connected through `IConnectionPoint`,
synchronized with `setComponentState`, released processor-first and
terminated controller-first), the host objects (`com.rs`: `IHostApplication`
that creates `IMessage`/`IAttributeList`, a memory `IBStream`, the
`IComponentHandler` that collects editor edits and restart requests),
preallocated per-block parameter queues and event lists (`params.rs`), the
audio thread (`audio.rs`), presets (`presets.rs`, `state.rs`) and the editor
(`editor.rs`). Evaluated and not used: `vst3-host` (drags in cpal, egui and
midir, owns its own process isolation) and `rack` (clones the SDK at build
time, untested on Linux).

**Protocol mapping.**

- **Ids.** A plugin id is `vst3.<class id>` (32 hex digits as `FUID::toString`
  prints them, byte order corrected on Windows), valid in the score's
  `plugin <alias> = <id>`. Parameters keep their VST3 `ParamID`.
- **Values.** The protocol speaks plain values; a continuous VST3 parameter's
  plain range is its normalized 0..1, a stepped one's is `0..stepCount` in
  whole steps (`stepped`, so the Sound drawer's slider moves in steps). The
  conversion needs no plugin call, so the audio thread converts ring
  parameter events with a sorted `(id, stepCount)` table.
- **Notes and controllers.** Note on/off become VST3 note events with the
  ring's note ids. MIDI controllers, channel pressure and pitch bend have no
  VST3 event: they become parameter changes through the plugin's
  `IMidiMapping`, read once per activation into a table (16 channels × 130).
  VST3 has no "all notes off" either: the helper keeps the notes each
  channel holds (`vst3/audio/notes.rs`), so CC123 and CC120 also end that
  channel's held notes, and a reset ends every held note before processing
  restarts (a plugin such as sfizz keeps looped sustains through a restart).
  An offline reset then renders silence until two blocks are quiet (at most
  10 s), whatever tail the plugin reports: many report none while a release
  still rings.
- **Note expression.** The ring's note expression event (protocol 3,
  `EVENT_NOTE_EXPRESSION`, the CLAP expression ids and values) becomes a
  `NoteExpressionValueEvent` for the note's id when the plugin lists that
  type through `INoteExpressionController` (volume, pan, tuning, vibrato,
  expression, brightness; read once per activation; VST3 values are
  normalized: volume = amplitude / 4, tuning = 0.5 + semitones / 240);
  pressure, which VST3 has no expression for, becomes a `PolyPressureEvent`,
  as does MIDI polyphonic aftertouch (`0xA0`). A CLAP plugin gets the same
  event as `clap_event_note_expression` on a CLAP note port, a MIDI-only
  port pressure as polyphonic aftertouch. The engine sends note on/off,
  channel controllers and pitch bend today; per-note expression travels as
  soon as the score produces it. `tests/vst3.rs` and `tests/sidecar.rs`
  check both formats against the fixtures.
- **Edits and restarts.** `performEdit` from the editor goes to the processor
  (the host's job in VST3) and to the parent as `ParamChanged`; the
  processor's own output changes go back to the controller and the parent.
  `setDirty` and — with the editor open — `restartComponent(kParamValuesChanged)`
  (a program picked in the plugin's own browser) are `StateDirty`, so live
  capture records them. `kLatencyChanged`, `kIoChanged` and
  `kReloadComponent` restart an active plugin; `kParamValuesChanged`/
  `kParamTitlesChanged` rescan the parameter list.
- **Flushes.** Parameter changes made while no block comes are delivered with a
  32-frame block of silence whose output is dropped; while inactive, a short
  activation does it before the state is read. The VST3 API allows a
  zero-length `process` for this, but common frameworks (DPF) return before
  reading the changes when a block is empty. A state read on an active plugin
  waits until the audio thread has passed the queued changes on.
- **State.** One blob, `NDV3` + version + the component chunk + the controller
  chunk (`state.rs`). A state or preset load first sets up processing once
  (some plugins — LSP — crash on a state load before they know the sample rate).
- **Presets.** `.vstpreset` files in the standard folders
  (`~/.vst3/presets/<vendor>/<plugin>/`, `/usr/share/vst3/presets`, the
  Windows and macOS equivalents), matched by the class id in their header,
  sub-folders as categories; and program lists (`IUnitInfo`), loaded through
  their program-change parameter, key `program:<list>:<index>`. A plugin with
  no presets at all (many VST3 instruments keep their own browser) is offered
  by its initial state, `plugin/<slug>/default` (`PluginIndexBuilder`; no
  origin, the helper loads nothing).
- **Editor.** `createView("editor")` attached to the helper's X11 window
  (`X11EmbedWindowID`, `crate::window`, shared with CLAP); the host's
  `IPlugFrame` resizes it and is also the Linux `IRunLoop` — the plugin's file
  descriptors and timers are served from the control loop. Windows (HWND) and
  macOS (NSView) embedding are release checklist items.
- **Editor warm-up.** Audio Modeling's SWAM instruments play silence until
  their editor has been attached once and its messages pumped. On Windows the
  helper attaches the editor to a hidden window for 0.5 s on the first
  activation of such a plugin (`needs_editor_warm_up`, `editor::warm_up`), so
  offline renders, freezes and live instances sound without a window ever
  being opened. macOS and Linux do no warm-up yet.
- **Stdout.** Plugins print freely (banners, logs). The helper keeps the real
  stdout on a private descriptor for the protocol and points descriptor 1 at
  stderr (`main::protocol_output`), for CLAP and VST3 alike.

**Both formats installed.** Dragonfly, Zam, LSP and many others install a CLAP
and a VST3 build. Both are indexed and play, but only the CLAP build is
offered for new sounds while it is usable (`PluginIndex.offered`, matched by
name, vendor without format words, and kind); switching it off offers the
VST3 build.

**Sounds prepared in the plugin's editor.** Commercial instruments are often
usable only through their own editor (library browsing, license activation).
The workflow is: put the plugin on a track (its preset or `default`), shape
the sound in its editor (live capture records it), then **Name and
describe…** on the plugin card (`PluginSoundNamer`): a new name saves a copy
the track switches to, the description is stored with the sound
(`plugins/<alias>/<name>.json` `description`), and `find_sounds
source=plugin` lists the project's described sounds first (tag `project`),
so the agent reuses them on other tracks with `set_sound`.

**Compatibility.** `cargo run -p nodaw-plugin-host --release --example
vst3_compat -- <list.txt> <out>` checks every plugin of a list: it loads,
plays in realtime-paced blocks, renders in offline mode, and its state
restores in a fresh instance (every visible automatable parameter equal, or
the very same state saved again where the plugin snapped a value). The table
and the list are in [vst3-compatibility.md](../vst3-compatibility.md).

**Tests.** `crates/plugin-host/fixtures-vst3` (`nodaw-vst3-fixtures`) is a
VST3 module of two plugins written on the same bindings: a tone instrument
with a separate controller that learns its mode only from an
`IConnectionPoint` message, a stepped parameter, a program list whose
program change the processor reports as an output change, CC 7 mapped to the
level; and a single-object gain effect. `crates/plugin-host/tests/vst3.rs`
covers scan, notes at exact offsets, MIDI mapping, stepped parameters, both
state chunks and messages, programs, `.vstpreset` files and an effect (with
no audio-thread allocations); `src-tauri` plays the tone through the engine's
unchanged proxies (`a_vst3_instrument_plays_through_the_same_proxies`).

## Heavy samplers and Windows plugins on Linux

> **Paused.** Windows plugins through Wine and yabridge are off in
> every build: the `src-tauri` feature `windows-plugin-bridge` gates them
> (`src-tauri/src/plugin_host/bridge.rs`), because mouse input in a bridged
> plugin's window lands offset with Wine 9.22+ (yabridge issue #382). The
> sections below describe the bridge as it works when built with the feature.

**Settling before offline work.** A large sampler (Kontakt and its kind,
sfizz, Decent Sampler) restores its state at once and reads its library in
the background; notes played meanwhile are silent or cut. No plugin format
has a "samples ready" signal (VST3 `IProgress` comes closest; the helper
implements it on its component handler and reports `Notice::Loading`), so
the host settles (`src-tauri/src/plugin_host/settle.rs`):

- **Offline** (song, stem and loop exports, `listen`, stem measurement,
  freeze, `describe_sound`, `macro_audibility`): before its first block an
  instrument plays a probe chord (C2–C6, 120 ms held, 120 ms release) through
  the ring, with a 30 ms pause between probes. Each probe also reads its
  helper's process tree (`activity.rs`, Linux `/proc`, Windows process times
  and I/O counters: CPU of the helper and every process it started minus the
  ring's `busy_ns`; bytes read, `rchar` plus `read_bytes` or
  `ReadTransferCount`) and whether an `IProgress` state-restoration task is
  open. File reads above 8 MiB/s and an open task always mean loading. The
  plugin is settled when it sounds and is idle (two probes in a row; four
  where nothing is measured and the sound keeps changing), or — background
  CPU alone never holds it — when the sound is steady (four probes within
  1 dB) and nothing is read: plugins that render on worker threads or run
  timers spend CPU all the time. A known sampler must stay calm for its
  whole quiet window (3 s) even while it sounds, since it may already sound
  from its first files and pause between files. A plugin that stays silent
  and idle for the quiet window (0.5 s; 3 s for heavy samplers and Windows
  plugins) is settled too: it has no samples on those keys. Then all notes
  and sounds go off on every channel (CC123, CC120), silent blocks render
  until the output falls below −80 dBFS (at most 2 s) and the plugin resets,
  so no probe is heard (`a_settle_hears_none_of_its_probes`, CLAP and VST3
  fixtures). The wait runs on the render thread and checks the render's
  cancel flag between probes and while it waits for a block; a plugin that
  answers no block for the maximum plus 10 s counts as hung and fails the
  render. Effects do not settle. Cost for a plugin that loads nothing: about
  38 ms per offline instance (59 ms against 19 ms with settling off, five
  `describe_sound` renders of the tone fixture), so 2,949 preset
  measurements spend under two minutes more in all.
- **Live:** probes would be heard, and preparing a plan holds the playback
  command lock, so nothing waits. A watcher thread follows the new instance:
  file reads and `IProgress` count for every plugin, CPU only for heavy
  samplers and Windows plugins (a synth's startup work, timers or an editor
  opening are no loading), and only two busy readings in a row (0.5 s) make
  it loading. Once the work stopped for the quiet window, the owning proxy
  resyncs the stream (plugin reset, held notes and parameter values sent
  again) — only when notes were started while the watcher ran and some are
  still held, so a plugin that loaded nothing is never reset mid-play
  (`a_live_plugin_that_loads_nothing_is_never_resynced`). A plugin that shows
  no work within 1.5 s (5 s for heavy ones) is left alone, and reaching the
  maximum ends the watch without a resync.
- **Bounds and settings:** at most 60 s by default; the Plugins page sets it
  per instrument (`Wait: auto`, `Don't wait`, or wait up to 30, 60, 120 or
  300 s; the `plugins` preference's `settle`, sent with `plugins.set_settle`;
  an entry that is not `off` or 1–600 s is dropped on its own). Heavy
  samplers are known by vendor or name (Kontakt, Spitfire, Orchestral Tools,
  Sine Player, EastWest, UVI, HALion, Vienna, Decent Sampler, sfizz, Ample
  Sound, Toontrack, Spectrasonics …, whole words; not Native Instruments'
  synths), which the helper reports with `Loaded { name, vendor }`
  (protocol 4). Protocol 5 adds `Notice::AudioThread`: the
  helper reports its audio thread and the parent asks realtime priority for
  it ([realtime-playback.md](realtime-playback.md)). Protocol 6 adds
  `Command::ParamFromText` (CLAP `text_to_value`, VST3
  `getParamValueByString`) and `Command::ParamToText` (CLAP `value_to_text`,
  VST3 `getParamStringByValue`), the plugin's pages of main controls in
  `Reply::Described` (CLAP `remote-controls`) and `ParamInfo.bypass`; a
  capture takes `texts` (values in the plugin's own words, applied after
  `params`) and reports `pages` and the `unread` ids; a value the plugin
  has not read back yet (it applies values only when it next processes
  audio) is reported as given, with the plugin's own text for it.
- **Progress:** `Health::loading` is up while a live instance loads and
  while an offline settle has waited longer than 0.5 s; plugin telemetry
  carries `loading` for live instances only (a render has its own progress),
  and the transport shows "Loading samples in <plugin>…"
  (`PluginLoadingChip`).
- **Cost of macro probes:** `macro_audibility` renders each candidate
  macro twice in a fresh helper, so every render loads and settles the sound
  again. A synth or a bridged synth pays about half a second per render; a
  heavy sampler pays its library load plus its 3 s quiet window, so binding
  eight macros of a Kontakt sound takes a minute or more. Reusing one settled
  instance between renders is the known improvement.
- **Measurement limits** (`activity.rs`): a child process that exits takes
  its CPU time with it (that reading looks idle); daemons the helper reaches
  but did not start (wineserver, a yabridge group host) are not counted;
  each reading walks `/proc/*/stat` (Windows: one Toolhelp process snapshot)
  once. On macOS nothing is measured and the sound alone decides.

**Timeouts** (`crates/plugin-ipc/src/timeouts.rs`). A native plugin: load
30 s, scan 30 s, other commands 10 s. A Windows plugin through yabridge
(Wine starts first): load 120 s, scan 90 s, other commands 30 s. A state
restore gets the command timeout plus 2 s per MiB of state (×4 for yabridge),
at most 120 s; a heavy sampler's restore always gets the 120 s (its state is
a small library path, and some samplers load the whole library inside the
restore); a preset load and a state read the load timeout. Offline instances
switch to offline mode before their state, so a sampler that loads fully in
offline mode does so. Captures, preset measurement, the compatibility
harness, the hub and commands on running instances (opening an editor and
reading its state take the load timeout, the rest the command timeout; the
instance keeps its table) use the same table. Whether a file is bridged is
remembered per binary, size and modification time. yabridge files are scanned one after another once the native files
are done, so the Wine server stays up between them.

**Windows plugins through yabridge.** yabridge (GPL-3.0, installed by the
user, never shipped) puts a chainloader in `~/.vst3/yabridge/<Plugin>.vst3`
(a renamed copy of `libyabridge-chainloader-vst3.so` beside a link to the
Windows module) and `~/.clap/yabridge/<name>.clap` (a copy of the CLAP
chainloader beside `<name>.clap-win`); both folders are standard plugin
folders, so they scan like native plugins.

- **Recognized** by yabridge's own folder (`yabridge` directly inside a
  `.vst3`, `.clap` or `.vst` folder) or by the chainloader itself (it exports
  `yabridge_version` and names `libyabridge-*`): the scan report's
  `bridge: "yabridge"`, the index's `bridged`, the Plugins page badge
  "Windows via yabridge", the longer timeouts and the heavy settle.
- **Environment:** on Linux the helper keeps `WINEPREFIX`, `WINELOADER`,
  `WINEDEBUG`, `WINEFSYNC`, `WINEESYNC`, `WINEDLLOVERRIDES` and every
  `YABRIDGE_*` variable (`process::WINE_ALLOWLIST`); `PATH` and `HOME` were
  kept already (yabridge finds `wine` on `PATH` and its libraries in
  `~/.local/share/yabridge`). Without `WINEPREFIX` yabridge takes the prefix
  the plugin lives in.
- **Which build plays:** a native build wins the plugin id over the same
  plugin bridged from Windows (`PluginIndexBuilder`), a bridged plugin is not
  offered beside a native build of it in either format, and of a bridged
  plugin's two builds the VST3 one is offered (`PluginIndex.offered`): with
  yabridge 5.1.1 and Wine 10 the CLAP bridge stops answering after a state
  restore (the first call after the plugin's main-thread callback waits for
  the bridge forever), while the VST3 bridge captures, renders and probes in
  about a second and opens its editor (`manual_yabridge_capture_and_probe`,
  an ignored test that takes `NODAW_MANUAL_YABRIDGE` and
  `NODAW_MANUAL_YABRIDGE_ID`). Helper
  timeouts name the command that did not answer.
- **Quiet helpers:** yabridge posts a desktop notification on every plugin
  load when the memory-locking limit is low (no realtime privileges), and
  NoDAW loads plugins in many short-lived helpers (captures, renders,
  measurements), so a bridged plugin's helper gets an unreachable session bus
  (`process::helper_process_for`, `Helper::spawn_for`, scans too); yabridge's
  messages still reach the helper log through stderr. The background preset
  measurement leaves bridged plugins out (every measurement would start
  Wine); their presets are found by name.
- **The Plugins page says what to install:** Wine and yabridge, by the user;
  `yabridgectl add <plugin folder>` and `yabridgectl sync`; the link goes to
  yabridge's GitHub page (sites claiming to be yabridge's are not).
- **Known limits:** with yabridge 5.1.1 and Wine 9.22 or later, plugin
  windows open but ignore mouse clicks (its development build fixes it) —
  loading, playing, offline rendering and states work (checked with Wine 10,
  [vst3-compatibility.md](../vst3-compatibility.md)). Every plugin starts a Wine host process (a
  `group` in `yabridge.toml` hosts several plugins in one process; instances
  of one VST3 or CLAP module always share theirs), so it loads about a second
  slower. The 32-bit bridge does not run under new WoW64 Wine builds; some
  copy-protected plugins (iZotope, D16) cannot be activated in Wine.

**Multi-output plugins** play their main output (the ring carries one stereo
pair; a VST3 plugin's first main audio output bus, a CLAP plugin's main
port). Routing further outputs to their own tracks is out of scope; a drum
sampler set to "multi-out" plays only what it sends to its main output.

## Plugin instrument articulations and the plugin sound library

**Articulation maps.** A project plugin sound may carry `articulations`
(`plugins/<alias>/<sound>.json`; `PluginArticulationMap` in
`src/Domain/Project/Types`): NoDAW articulation name (the score's vocabulary,
`ARTICULATION_NAMES`) → the plugin's title for it and up to 16 output events,
each on a MIDI channel 0..15:

- `note` — a keyswitch with its velocity, pressed and released before the
  note, or `hold` (held through the note, Reaticulate's `note-hold`);
- `cc` — a controller value (Spitfire's UACC is CC32);
- `program` — a program change;
- `route` — the articulation's notes themselves play on another channel.

Plus a `defaultName` (what notes without an articulation play) and its
`source` (`vst3`, `reabank`, `manual`). The TS codec
(`PluginArticulationMapCodec`) and the native reader (`format/project/
plugin_sounds.rs`) bound it the same way: 64 articulations, 16 events, a
64-character title, nothing unknown.

**Playing them.** `PluginArticulationResolver` gives plugin tracks the same
switch as recorded instruments (`SampledArticulationResolver`, which
now leaves playing plugin tracks alone): a note plays its technique, its own
articulation when the map has it, the track's `articulation=`, else the
map's default; an unmapped request is warned once per track with the names
the map has. The events land right before each note (`PlanEventBuilder`):
channel-1 keyswitches and controllers as the plan's own `noteOn`/`noteOff`
and `control` events, everything else (program changes, events on other
channels) as the new plan event `midi { status, data1, data2 }` — a channel
voice message built-in voices ignore and the plugin proxy passes on as raw
MIDI. A note's articulation layer is its index in the map
(`Articulation::Custom(i)`); articulations that route their notes give the
instrument `noteChannels` (`ClapPluginParams`), and the proxy plays a note of
layer `i` on `noteChannels[i]` (the ring event's channel; the VST3 backend
now honors it). Notes of one articulation that overlap (a chord, a legato
line) share one held keyswitch, released with the last of them; legato
overlaps follow the written articulation, so a plugin's legato patch hears
connected notes. A seek, loop or graph swap chases the switches before the
held notes (`engine/chase.rs`: every controller's latest value, the latest
raw controller and program change per channel, the track's latest keyswitch
taps); a live resync after loading replays the held notes without them. The
MIDI export gives every track one channel: switches on the plugin's first
channel land on it, switches for other channels and channel routing are
left out. VST3 plugins take program changes through their `IMidiMapping`
program parameter (`kCtrlProgramChange`); a CLAP plugin whose note port
takes no MIDI receives no raw controllers or program changes, so map such a
plugin with keyswitches.

**Where maps come from** (Sound drawer → plugin card → Articulations…,
`PluginArticulationDialog`, `PluginArticulationEditor`):

- **The plugin's keyswitches**: `plugins.keyswitches` asks the track's
  running instance first (`Command::GetKeyswitches`, protocol 4; sfizz, for
  one, delivers its keyswitches to its controller only through its editor's
  timer), else a disposable helper with the sound loaded. The VST3 backend
  reads `IKeyswitchController` (bus 0, channel 0: title, short title, the
  remapped key or the lowest of the range, kind); CLAP has no such list.
  `KeyswitchMapBuilder` keeps note-on and key-range keyswitches whose title
  matches a NoDAW name (`ArticulationNameMatcher`, `ArticulationNameSynonyms`).
- **A Reaticulate bank** (`.reabank`, Apache-2.0, reaticulate.com):
  `ReabankParser` reads banks, `//!` metadata (first value wins), clones
  (`clone=` by `id=` or by path `<group>/<name>`, clones of clones), banks
  and articulations flagged `f=hidden` left out, and `o=` events (`program`, `cc`, `note`, `note-hold`;
  `@ch` also routes the notes unless the event starts with `-`; `pitch`,
  `art` and conditional `%` events are skipped and counted);
  `ReabankMapBuilder` matches names first, then icons, and cuts titles to one
  short line. On the factory file (`tests/Support/Reaticulate`, Apache-2.0;
  217 of its 218 banks, the 218th flagged hidden) 809 articulations match a
  NoDAW name; the rest (multitongued, cuivre …) are listed for mapping by
  hand. Only the first 4 MiB of a file is read.
- **By hand**: name, title, events (a keyswitch typed as `C1` or `24`, with
  middle C as C4: Kontakt and Cubase call it C3), channel, hold, the default.
  A map is checked as a save checks it before it reaches the project. There
  is no "learn" from a MIDI keyboard yet (NoDAW has no MIDI input).

The playing-technique vocabulary grew by eleven orchestral names common in
plugin maps (`col-legno`, `sul-ponticello`, `sul-tasto`, `flautando`,
`trill`, `flutter`, `bartok-pizzicato`, `portato`, `sforzando`, `fall`,
`rip`), mirrored in `content/manifest/articulations.rs`.

**The plugin sound library** (`PluginSoundLibrary`, SQLite
`plugin_library_sounds` and `plugin_articulation_maps`, the user's own data:
never derived, never dropped): **Save to my library** on a plugin card keeps
the sound's state (`plugins.library_keep` copies the registered blob to
`<app data>/plugin-library/<sha256>.state`), its parameters, articulation
map, description and the track's `sound.param:` controls. `find_sounds
source=plugin` lists library sounds after the project's own and before
presets (`plugin-library/<id>`, tag `library`, plus `articulations`);
`details` describes one from the library; `set_sound preset=plugin-library/<id>`
and the Sound picker (`PluginPresetPicker`, "My library") copy it into the
project (`PluginLibraryAssigner`: `plugins.library_load` checks the blob
against its name and registers it, the project stores it, the alias,
track and controls follow) as one Undo step. A container plugin (Kontakt,
Decent Sampler, sfizz) is thereby usable by the agent once the user saved
the libraries they set up in it. A library id comes from the name (ASCII
words, `-2` when another sound has it, `sound` when nothing is left);
saving under an existing name (any case) replaces that sound, and assigning
the same library sound again uses the project's copy. The Plugins page lists
the library (**My plugin sounds**) and removes a sound after a confirmation
(`plugins.library_prune` drops blobs no stored row names, rows this session
could not read included; a replaced state goes the same way). A map can be kept as
the plugin's default: new sounds of that plugin start with it.

**Agent.** `find_sounds` lists a plugin sound's `articulations`, `details`
names them with their titles, and `write_tracks` leaves out a clip or track
that names a technique the track's plugin sound does not map, under
`notApplied` with the names it maps (`PluginArticulationGuard`); built-in
note articulations (`:staccato`, `:accent`) always play. The prompt says to
use only listed names.

**Tests.** `crates/plugin-host/tests/vst3.rs` (the fixture tone lists two
keyswitches and plays palm mute at a quarter level),
`plugin_articulations_switch_by_raw_midi_and_route_notes_to_their_channel`
(engine → proxy → VST3: a raw-MIDI keyswitch, a routed channel),
`src-tauri/tests/plugin_format.rs`, `PluginArticulationResolver.test.ts`,
`ReabankParser.test.ts`, the agent tools (library round trip across projects,
`notApplied`, default maps) and the dialog in jsdom.

## Free plugins installed on request

The Plugins page's **Free plugins** section installs a short catalog of free
plugins without leaving NoDAW. Nothing is bundled or redistributed: the user
starts each install, the download comes from the authors' own release page at
a pinned version, and each plugin keeps its authors' license (shown on the
card, linked to its text).

- **Catalog** — `src-tauri/src/plugin_install/catalog.json` (Linux x86_64 for
  now): id, name, vendor, version, kind, license and its URL, homepage, the
  download (`url`, `sha256`, `bytes`, `archive`: `zip`, `tar.gz`, `tar.xz`,
  `7z` or `deb`), the `files` taken from the archive, an optional `content`
  archive whose folder is placed beside the plugin (Surge XT's patches and
  wavetables), optional `terms` the user accepts first (LSP's binary EULA) and
  `minGlibc` (the card says when the system is too old). The page only ever
  sends a catalog id; URLs and hashes never come from the renderer.
  Version 1: Surge XT, OB-Xf, Dexed, Six Sines, Dragonfly Reverb, LSP Plugins,
  Chow Tape Model, BYOD and Chow Centaur. Left out on purpose, linked under
  "Plugins worth trying" instead: releases without a fixed version to pin
  (Airwindows Consolidated's rolling tag, Odin 2 and Monique nightlies),
  per-distribution packages (sfizz) and vendors that ask for a sign-up or a
  license click on their own page (Decent Sampler, Pianoteq, TAL).
- **Install** (`plugins.install`, `src-tauri/src/commands/plugin_install.rs`)
  — the download goes through the content packs' resumable `Transfer`
  (progress on `plugin-install://progress`, cancel keeps the partial file),
  is checked against its sha256 and unpacked by
  `src-tauri/src/plugin_install/unpack.rs`: only the listed paths (or every
  `.clap`/`.vst3` for a picked file), no path leaving the staging folder, no
  links inside a bundle, 4 GiB at most (an xz stream is decoded to a bounded
  file, never into memory), a Debian package's `data.tar` (plain, xz, gzip or
  zstd) only — no package script ever runs. One install per plugin runs at a
  time (the id is held in the download registry until it returns). `install.rs` builds
  `<app data>/plugins/<id>/` next to the old one and swaps it in with a
  `nodaw-install.json` record; the archives are deleted afterward.
- **Remove** (`plugins.uninstall`) deletes only folders carrying that record.
- **Add a downloaded file…** (`plugins.install_file`) installs every CLAP and
  VST3 bundle of an archive the user downloaded from a gated vendor page that
  is built for this system (an ELF `.clap`, a `.vst3` with
  `Contents/<arch>-linux/`; hidden and `__MACOSX` entries skipped) as
  `file-<first plugin's name>`, replacing an earlier picked install of the
  same plugins.
- NoDAW's plugin folder is always scanned, first (`plugins.scan_reports` is
  bounded to 512 files; hidden entries such as installs in progress are
  skipped), and `FreePluginInstaller` (`src/Application/Plugins/Models`) asks
  the plugin manager to scan again after every install or removal — a request
  during a running scan queues one more — so a plugin is offered at once.

## Fast offline renders with plugins

Offline renders that play plugins (`listen`, exports, the automatic mix's
stem and mix measurements, freezes, preset measurements) would otherwise start,
load, restore and settle every plugin again, one after another.

- **Kept playback instances** (`WarmPool::live`): a song switch retires the
  old song's graph, but its instances stay loaded (at most 64 idle, for 10
  minutes, none with an open editor; below 6 GiB of available memory the
  longest idle one goes, one a second, so the songs played last stay), so
  switching back takes them over by identity like any plan swap instead of
  restoring a sampler's library again (the DRS kit takes 23 s on Windows).
  The live claim holds its lock only to pick a running instance, the track's
  own first, so a preparation starts its new helpers side by side.
- **Warm instances** (`src-tauri/src/plugin_host/warm.rs`): an offline
  instance stays loaded after its render. The next offline render of the
  same sound (plugin, file, state, preset) takes an idle one instead of a new
  helper: it is reset like a seek to the start (`Stream::seek`), its owner
  token cleared, and the new plan's parameters arrive on its first block as
  in a live hand-over (`send_changed_params`); a settled instance does not
  settle again. Only idle instances (no render holds one) are handed out;
  crashed, exited and abandoned ones never are (`Health::abandoned`: a
  render canceled inside a settle or a block, or a block that never came).
  A reset is not a fresh plugin: a keyswitch latches inside a sampler (the
  VST3 tone fixture's palm mute) and outlives it. So an instance is
  **tainted** and never reused (`Health::tainted`, `Stream::note_state`)
  once it plays a sound that switches articulations (`ClapPluginParams.latching`,
  set by `PluginArticulationResolver` for a map with keyswitch, controller or
  program outputs), a note outside C2..C7 (`REUSABLE_KEYS`: keyswitch
  zones lie below and above), a note on another channel, a program change
  or raw MIDI; controllers and pitch bend on the first channel are reset on
  reuse (reset-all-controllers, sustain off, all notes off, bend centered).
  Parameters return through the plan diff; the plugin's saved state only
  changes through parameters offline.
  At most 24 idle instances stay, each for 120 s; while the system has less
  than 2 GiB available (`memory::available_bytes`; on Windows the smaller of
  free physical memory and free commit, which without a page file is what
  other programs use up) the longest idle one goes once a second, and
  idle ones give up their places under the instance limit before a new
  helper would be refused (`PluginHub::reserve`). A new helper also needs
  memory (`plugin_host/memory_gate.rs`, every platform): it starts only while
  the system keeps 1.5 GiB available beyond 512 MiB for each helper still
  loading; below that idle warm and kept instances go first, then an offline
  start waits up to 60 s for the renders beside it (or until its render is
  canceled) and a playback start 5 s, and one that still finds none fails
  naming the free memory. Without it a song of 24 plugin tracks opened cold
  on Windows without a page file started 34 helpers for `listen` beside the
  background preparations, ran out of commit, and the app aborted on its
  next allocation (`rust_oom`) without a word. Preset measurements
  (`measure::describe`, `audibility`) render all their probes on one warm
  instance and then stop it (`forget_warm`), so the background measurement
  never pushes the songs' sounds out of the pool.
- **Side by side**: offline factories create plugin instruments in parallel
  (`InstrumentFactory::creates_side_by_side`), without the live claim lock,
  and plugin tracks render on the rayon pool like any independent track
  (`renders_independently` excludes only track sidechains): each plugin runs
  in its own process, so the first-block settles of several samplers overlap.
  The workers carry the render's cancel flag (`InheritedCancel`; rayon runs
  even the caller's own job on a worker).
- **Helpers start from one long-lived thread** (`spawner.rs`): a helper asks
  for SIGKILL when its parent dies, and Linux sends it when the _thread_ that
  started it ends — a helper started on a short-lived worker (a stem
  measurement thread, a blocking task) died with it.
- **Stem measurement** starts the jobs that play plugins first
  (`stem_batch::plan_jobs`), so a sampler's load and settle are not the tail
  of a batch; the whole-mix rounds (`#premaster`, `#master`) reuse each
  other's warm instances and render one window, the one with the most note
  energy; each stem's loudest window is measured on the workers
  side by side once the renders end (one after another, a 16-track batch
  spent ~6 s there).

Measured on 2026-10-14 (16 tracks, 8 plugin tracks: Surge XT, Monique
through yabridge, sfizz with a bass library; `listen` of 16 bars through the
MCP server, fresh app):

|                                            | before   | after     |
| ------------------------------------------ | -------- | --------- |
| first `listen` (stems, mix rounds, render) | 74.9 s   | 40–47 s   |
| `listen` of another range, nothing changed | 13.1 s   | 4.7–5.0 s |
| macro audibility, 8 probes                 | 16 loads | 1 load    |

With whole-mix stems measured on one window, the same song and machine on 2026-10-14, with render-ahead preparing its heavy tracks:

| first `listen`, bars 1–16                                  | per-track stems | `#premaster` | `#master` | total  |
| ---------------------------------------------------------- | --------------- | ------------ | --------- | ------ |
| three mix windows, stems measured one after another        | 15.8 s          | 2.5 s        | 2.5 s     | 23.3 s |
| one mix window                                             | 16.0 s          | 1.9 s        | 1.9 s     | 22.8 s |
| one mix window, stems measured on the workers side by side | 10.8 s          | 2.0 s        | 2.0 s     | 17.4 s |

The reference songs (`bench:sound --compare nodaw147-before nodaw147-after`)
render identically or within a −85 dB null test: on them the window with the
most note energy is the loudest one.

## Pro samplers and container plugins in the library

The professional instruments are containers: the plugin is an engine and the
sound is the library loaded inside it through its own window. No host can
tell Kontakt "load this .nki", so the library gets such sounds two ways.

**SFZ instruments as sfizz sounds** (Plugins → My plugin sounds → **Add SFZ
instruments…** or **One SFZ file…**, `SfizzSoundImporter`,
`plugins.library_pick_sfz`/`plugins.library_add_sfz`,
`src-tauri/src/plugin_host/sfizz_sounds.rs`): every `.sfz` of the picked
folder (or the one file; samples beside its folder are read through the
folder above, as user libraries are) becomes a sound of the sfizz VST3
(`vst3.E8FAB71815ED46E38B5983101E12993F`) without opening its editor.

- NoDAW writes sfizz's own state: the component chunk exactly as
  `SfizzVstState::store` writes it (version 5, little endian, Steinberg
  `IBStreamer`: a string is its byte count with the closing zero, the bytes,
  the zero; a bool an `i16`), every field at sfizz's default but the SFZ path
  and the volume, in NoDAW's VST3 envelope (`Chunks`, moved to
  `nodaw-plugin-ipc::vst3_state` so the app builds states too) with an empty
  controller chunk (sfizz's controller reads the component's). Checked
  against the real plugin: `manual_sfizz_reads_the_state_nodaw_writes`
  loads the state and gets the same bytes back from sfizz (it adds the SFZ's
  default controllers to the list) and plays the instrument.
- The volume is the instrument's measured level: the flattened SFZ
  (`sfz_flatten`, only files inside the library folder,
  `SfizzInstrument::open_flat`) is played through the engine's sfizz at the
  reference pitches (`ReferenceLevel`, drum pitches for a kit) like a user
  pack, and the correction becomes sfizz's volume, clamped to its −60..+6 dB
  range — a quiet DI library is raised as far as sfizz allows and the
  automatic mix trims the rest.
- The SFZ's keyswitches (`sw_last` with the `sw_label` of its header,
  `sw_default`; `FlatSfz::keyswitches`) become the sound's articulation map
  (source `sfz`, `KeyswitchMapBuilder`, NoDAW names by `ArticulationNameMatcher`;
  `sw_default` is the default when it is mapped). Labels without a NoDAW name
  are reported for the Sound drawer's Articulations dialog. A `label_ccN`
  controller named like an articulation (`FlatSfz::controls`; Black And Green
  Guitars' `label_cc70=Muting` is the palm mute) switches it at 127 over the
  default keyswitch, and every other articulation sends it back to 0 — the
  whole state per articulation, as Cubase expression maps and Reaticulate
  banks list it.
- A program whose standard reference notes are all silent (a cymbal on keys
  of its own) is measured on up to 16 of the keys its regions start on.
- The lowest and highest key its regions play (`metadata::playable_range`,
  not for a kit) is the sound's `playableRange`, kept in the library (SQLite
  migration 7) and in the project's `plugins/<alias>/<sound>.json`. The
  compiler moves notes beyond it by octaves into it (`PlayableRangeResolver`,
  as for a pack instrument): sfizz plays nothing on a key without a region,
  so a choir written below its lowest sample was silent. Written notes
  (melody, notes, abc) moved so get a range warning; a generated voicing
  (chord, arp, line) is fitted quietly. `find_sounds` shows it as `range`.
- Each entry remembers its SFZ file (`source`, `sfz:<absolute path>`,
  SQLite migration 3): adding the same file again updates that entry (its id
  and name stay), and nothing else is ever replaced — a name another sound
  already has (an earlier capture, another library's `Piano.sfz`) gets a
  number within the title length (`Piano 2`). Its description starts with
  the guessed role and tags
  (`metadata::role`/`tags` over file, folder and label words), so
  `find_sounds` finds it by instrument.
- The state names the SFZ by absolute path: a moved library plays silent
  until it is added again. The state blob is kept in the library's store and
  registered with the host at once.

Why both paths: NoDAW already plays SFZ natively as a user pack (Content → Your sample libraries) — that stays the default (no helper process,
no IPC latency, it plays in exports and freezes like any recording). The
sfizz sound is for users who want the plugin's own path (its editor, its
CC handling) or bring sfizz sounds from elsewhere.

**Decent Sampler**: not on this machine (its download asks for an email
address) and its JUCE state was not inspected, so it is captured like any
container; its presets also import natively as user packs (`.dspreset` with
keyswitches → articulation layers).

**Capture mode for closed containers** (Sound drawer → plugin card →
**Capture sounds…**, `PluginCapturePanel`, `PluginLibraryCapture`,
`plugins.snapshot_live`): it opens the plugin's window; the user loads an
instrument there, names it in the panel (pre-filled `<plugin> <n>`) and
presses Enter, then loads the next. Each save reads the state the running
plugin plays at that moment (`editors::snapshot_live`: `GetState` whether or
not the plugin marked it dirty, registered, the instance and the editor's
pending edits untouched — the project and its Undo history do not change),
asks the running plugin for its keyswitches (VST3 `IKeyswitchController`;
the track's map stays when it lists none) and keeps the sound with the
track's controls. Saving under a name the library has replaces that sound.

**Agent**: the studio overview of every turn names the user's plugin library
by plugin (`SoundShelves.studio`: "The user's plugin sound library: 12 sounds
they prepared … — sfizz: DI Bass, …; Kontakt: …"); `plugin-library/<id>`
sounds already rank first in `find_sounds`. The instructions tell
the agent that a sampler plugin plays only the library loaded in it: when the
user wants an instrument they own only inside one and the library has no
sound of it, it says so and points to Capture sounds or Add SFZ instruments.

## Vendor preset formats

Some plugins keep their presets in their own file format, and their own preset discovery does not list those files. The scan reads them in `crates/plugin-host/src/vendor_presets/`. Each one is listed like any other plugin preset, with the key `state-file…`. Loading it hands the converted file to the plugin as its state: CLAP `state.load`, or the VST3 component chunk.

| Plugin          | Files                                                          | Folders (Linux; macOS and Windows per vendor)                                                       | Key (`StateFileFormat`)                                                                                                                                                                                                          | Metadata                                                       |
| --------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Vital, Vitalium | `.vital` JSON with `settings`                                  | `~/.local/share/vital`, `~/.local/share/vitalium`, `~/Documents/Vital`                              | `state-file`: the file is the state                                                                                                                                                                                              | `preset_name`, `preset_style` (category), `author`, `comments` |
| Odin 2          | `.odin`: a JUCE `ValueTree` stream                             | `~/.local/share/odin2`                                                                              | `state-file:juce-value-tree`: converted to XML, then into JUCE's `VC2!` envelope                                                                                                                                                 | folder (category)                                              |
| TAL-NoiseMaker  | `.noisemakerpreset`: XML                                       | `~/.toguaudioline/TAL-NoiseMaker/presets`                                                           | `state-file:juce-xml`: the XML in JUCE's `VC2!` envelope                                                                                                                                                                         | folder (category)                                              |
| OB-Xf           | `.fxp`: a VST2 chunk program (`CcnK`/`FPCh`, plugin id `OBXf`) | macOS: `~/Library/Application Support/Surge Synth Team/OB-Xf/Patches` and the same under `/Library` | `state-file:fxp-chunk`: the program's chunk (JUCE `VC2!` XML, parameters as attributes of the root) wrapped as the plugin's own `single-program-format` state (`obxf.rs`); in the older shape the plugin keeps its current sound | program name, folder (category)                                |

A vendor is matched by the plugin's name, whatever its format: CLAP and VST3 builds both list the files, and the index offers them under the CLAP build. The walk is bounded and deterministic: folders in name order, at most 2,000 files per vendor, at most 4 MiB per file. Empty, malformed or oversized files are left out, and a malformed file never fails the scan. u-he presets (`.h2p`) need no reader, because u-he's CLAP preset discovery lists them. Serum's `.fxp` is not read: no headless check is possible without the plugin.

Every scan report names the folders it read presets from (`presetFolders`). The catalog caches a hash of those folders' files (`folders_fingerprint`: path, size and modification time; bounded), so adding, editing or removing a preset scans the plugin file again. Every file preset carries `fileStamp` (size and modification time). The index keeps a measurement only while the stamp is unchanged. A remembered measurement failure records the stamp it failed on, so an edited preset is measured again without a plugin update. The VST3 builds of Odin 2 and TAL take the same files.

Checked headless (`cargo run -p nodaw-plugin-host --example render -- <plugin> <id> out.wav --preset <file> --key <key>`). Every preset render differs from the plugin's default:

| Plugin                                             | Default peak | Preset peak   |
| -------------------------------------------------- | ------------ | ------------- |
| Vitalium (VST3), `.vital`                          | 0.889        | 0.337         |
| Odin 2 CLAP / VST3, `.odin`                        | 1.060        | 0.382 / 0.417 |
| TAL-NoiseMaker CLAP / VST3                         | 0.280        | 1.589         |
| Diva CLAP, `.h2p` through its own preset discovery | 0.828        | 0.570         |

## Plugins that crash in the offline render mode

Offline renders (exports, `listen`, the automatic mix's stems, render-ahead, freezes, preset measurements) put a CLAP plugin in the CLAP offline render mode and wait for every block. u-he Diva's CLAP build (1.4.8, demo) aborts on its first block in that mode: it logs "thread-error: this code must be running on the main thread" and calls `std::terminate`. Its VST3 build renders fine in `kOffline`, and the CLAP build plays in the realtime render mode.

- **Remembered.** When a helper exits while it renders in the offline render mode, the supervisor suspects the plugin for the session and the render runs offline once more; a second exit of the same file records the plugin id with its file's fingerprint (`plugin_host/render_modes.rs`, `<cache>/plugins/render-modes.json`). It does this before the render sees the helper gone. A helper also exits for reasons that are not the mode's (the system out of memory while a song's samplers load their libraries side by side, a killed helper): sfizz, recorded from one such exit, rendered in the realtime mode from then on (`one_stop_is_a_suspicion_and_a_second_one_is_learned`). Checked on Windows only; needs a check on Linux and macOS. From then on the plugin's offline instances get the realtime render mode (`SetOffline { offline: false }`), while the stream still waits for every block. The render mode is part of the warm-pool identity, so the two kinds never mix. An updated plugin file (another fingerprint) gets the offline mode again.
- **Retried.** A render that fails after a plugin stopped in the offline render mode meanwhile runs again, at most twice: offline once more, then in the realtime mode once learned (`RenderModes::retrying`, `plugin_host::retrying`). This covers the measurement (`describe`, macro audibility), `listen`, render-ahead bounces, freezes, and the song, stems, loop and SFX exports. The automatic mix's stem batches report each stem's failure inside a successful result, so `analyze_with_plugins` (`commands/stem_analysis.rs`) measures the stems that failed again the same way; a stem that fails in both modes stays a failure. Other exports fail once and work when the user exports again.
- **Settled without a chord.** The realtime render mode promises real-time pacing, and a sampler there streams its samples on a background thread that counts on it. Given the settle's probe chords as fast as it answered, sfizz kept one looped voice of the probe sounding that no note-off, all notes off or reset ended, so every export, prepared track and stem measurement of that sound carried it; paced at real time it still did while a song's tracks prepared side by side. An instrument in the realtime render mode therefore settles without notes (`settle::Probing`): silent blocks at real-time pace until it reads no files and reports no `IProgress` task for the quiet window, its CPU not counted (`manual_sfizz_realtime_render_starts_silent`). Checked on Windows only; needs a check on Linux and macOS. Any helper exit during an offline render teaches the realtime mode, a crash for another reason included.
- **Not the mode's fault.** A plugin that crashes in the realtime render mode too is forgotten. Surge XT 1.3.4's `Dan Maurer/Rhythms` presets (`Pulstronic`, `Lanes`, `Pick Me`) crash in both modes in `note_to_pitch_ignoring_tuning`. They stay remembered preset failures and are not offered.
- **Checked.** The fixture `org.nodaw.test.offline-crash` implements the CLAP `render` extension and aborts on a note in the offline render mode. Its measurement succeeds through the retry, the plugin is remembered across a new memory and forgotten once its file changes (`a_plugin_that_crashes_offline_renders_in_the_realtime_mode_from_then_on`). A plugin that crashes in both modes is not remembered (`a_crash_in_both_render_modes_is_not_remembered`). With Diva installed, `manual_diva_measures_in_the_realtime_render_mode` measures `MK Bass In Tube` (-17.3 LUFS) after its two crashes.
- The `render` example stops waiting when its helper exits in `--offline` and prints the exit status.

## What effect presets do, Windows presets on request, instrument parameters by name

- **Effect presets are measured.** `plugins.describe_effect` (`plugin_host/effect_measure.rs`) renders two fixed test signals dry and through the effect on the master, offline, on one warm instance, and measures the difference. The mix is the built-in drum kit (short kick and snare decays) under a held chord of the VA synth (short release): a loud second, the same 18 dB softer for a second, then two seconds of silence. The sine is B3 (247 Hz, the middle of the 250 Hz third-octave band) held for a second. The dry renders are made once per session. The result (`PluginEffectDescriptors`) holds the loudness change; the centroid change in octaves; compression, which is how much more the loud second loses than the soft one; the crest change (punch); the width change; the harmonics, which is the energy beside the sine's band against the band, level-matched to the dry sine so the analysis floor counts alike; and the tail, which is the level 0.5–1.5 s after the mix stops against the loud second, minus the dry mix's.
- **Thresholds** (`PluginEffectWords.ts`, `PLUGIN_EFFECT_CHARACTER`) come from installed effects (`manual_effects_describe_what_they_do`, `NODAW_MANUAL_EFFECTS=<id>|<file>[|<param>=<value>,…];…`):

  | Effect (settings)                  | Level | Brightness | Compression | Crest | Width | Harmonics | Tail |
  | ---------------------------------- | ----- | ---------- | ----------- | ----- | ----- | --------- | ---- |
  | LSP Compressor (−40 dB, ratio 0.8) | −16.3 | +0.34      | +15.2       | +8.8  | 0     | 0.1       | 0    |
  | LSP Compressor (−30 dB, ratio 0.5) | −8.1  | +0.29      | +6.9        | +2.2  | 0     | 0.0       | 0    |
  | LSP Limiter (−20 dB)               | +9.8  | +0.24      | +9.0        | −3.6  | 0     | 31.1      | 0    |
  | Dragonfly Hall (default)           | −1.7  | +0.03      | +2.7        | −0.2  | +0.11 | 8.6       | 45.4 |
  | Chow Tape (default)                | −2.1  | −0.20      | −0.6        | −0.1  | 0     | 28.5      | 0    |
  | LSP Chorus (default)               | +2.3  | −0.01      | +1.0        | +1.5  | +0.18 | 0.3       | 0    |
  | Fixture gain at a quarter          | −12.0 | 0          | 0           | 0     | 0     | 0         | 0    |

  A compressor with a slow attack raises the crest (its transients pass), so compression is measured by the loud and soft seconds, not by the crest. A reverb fills the soft second and the sine's neighboring bands a little, so compression above 4 dB and harmonics above 15 dB count. Effect words: brighter, darker, compressed, punchier, saturated, clean, wider, narrower and spacious, each with its request synonyms (glue, drive, reverb…). A preset whose measurement agrees gains in `find_sounds`, one that contradicts it loses (like the instrument sound words), and `verbose` lists the measured character. An effect that silences the mix is no finished sound.

- **Stored** in the preset index as `effect` (SQLite `plugin_index_presets.effect_json`, migration 6), kept through rescans while the file is unchanged. The background pass (`PresetFingerprinter`) measures effect presets the same way as instrument presets: two at a time, paused while the song plays, failures remembered per plugin version.
- **Windows plugins through yabridge** stay out of the background walk (each measurement starts Wine), but presets `find_sounds` showed, or described with `details`, are measured. A walk that has ended starts again for them. Their sound words and effect words then hold like a native plugin's.
- **`set_sound` `params`** set an instrument plugin's own parameters like `set_effects` does for effects (`PluginSoundTuner`, `PluginParamTuning`): by id, exact name or `group/name`, as numbers in the plugin's range or in its own words (`"800 Hz"`), with a preset in the same item or alone for the plugin sound the track plays. The sound is captured again, as a copy when any other place of any song plays it. The track's macros on a tuned parameter start at the value the plugin read back, their range widened to hold it. The result's `pluginParams` lists what the plugin read back and what it did not take: an unknown name, words the plugin could not read, or a number outside the parameter's plain range (refused, never clamped — `set_effects` alike). A change no score command carries (no macro moves the parameter) is committed as a project edit, one Undo step (`ProjectOnlyBatch`). An effect's values stay with `set_effects`.
- **Main controls without remote-controls pages** (`PluginControls`) add well-known effect controls to the proposed macros: threshold, ratio, makeup, knee, mix (dry/wet, wet, blend), input, ceiling, delay time, feedback, decay or size, pre-delay, rate, depth and width (`PLUGIN_CONTROL_SYNONYMS`). They come in the plugin's own order, at most 16, and are never proposed as macros. Attack and release macros prefer a `time` parameter over an `attack threshold`.
- **Catalog**: Absynth (Native Instruments, pro: pads, polysynth, effects), Thaumaturge (Cold Iron Circuitworks, pro) and DistoBlast (Audio Blast, good). The last two are matched by their unique names whatever vendor string the build carries.
