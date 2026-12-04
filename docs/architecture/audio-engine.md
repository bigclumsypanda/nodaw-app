# Audio engine

The engine core is `crates/dsp`; the RenderPlan compiler, plan differ, loop resolver and playback session are TypeScript in `src/Application/Audio`. Related pages: [realtime-playback.md](realtime-playback.md), [render-ahead.md](render-ahead.md), [automatic-mix.md](automatic-mix.md), [effect-chains.md](effect-chains.md), [automation.md](automation.md), [plugin-host.md](plugin-host.md).

## Engine core and instrument kinds

- `crates/dsp` is the audio engine core (no Tauri dependencies, `libm` math, no allocations or locks on the process path); `crates/dsp-wasm` must stay a thin wasm32 wrapper.
- The `airwindows` effect kind wraps a curated allowlist (`crates/dsp/src/fx/airwindows.rs`, vendored sources and how to add one in `crates/fx-sys/vendor/airwin2rack/NODAW.txt`): parameters are the upstream names lowercased (`drywet`), reset restores a post-construction snapshot in place without allocating, `rand()` seeding is made deterministic by a forced-include prelude, and test builds count C++ allocations inside process/reset (`alloc-guard`).
- Without the native feature (wasm, `dev:web`) each algorithm plays its nearest starter effect and the engine reports `EffectSubstituted`: the web build is not the reference sound.
- The `reverb` kind plays named spaces (`crates/dsp/src/fx/reverb_spaces.rs`: ten CloudSeed parameter sets on Ghost Note Audio's Dark Plate base, four Airwindows reverbs and the own FDN), each with a measured RT60 range and an energy-matching wet gain, behind a tempo-aware pre-delay and return high/low-pass:
  - The score says `master reverb=<space> room=0..1` (`ReverbSpacesConfig.ts`).
- A second bus `fx-room` carries short room ambience next to that long tail: it is in the plan only while some track sends `mix <track> room=0..1` (about 1.8 % of a core more), plays `room-small` unless `master room.reverb=<space>` picks another, `room.room=` scales it and `room.lowcut=`/`room.highcut=` filter its return:
  - The Mix drawer has a Room send slider on the strip and in Advanced and the master reverb popover sets both buses' space and decay
  - `more room` raises the send and `closer` lowers the send, the long tail and adds 1 dB (intents start from what a track plays, so an unset send role starts at its default send ≈ 0.25).
- CloudSeed (`crates/fx-sys/vendor/cloudseed/NODAW.txt` lists its local changes) runs only at 48 kHz and in a fixed 64-frame grid (taken off the pre-delay) because its modulation is per call; without native effects every space plays the FDN and is reported as substituted.
- The `dx` kind (`crates/dsp/src/dx`) plays the six-operator voice of the vendored Plaits port directly: a 16-voice pool, pedal, bend, mod wheel on the LFO, legato/glide, and macros for brightness, carrier attack/release, character (feedback) and motion; the `fm/*` presets are its patches.
- A project sound or score patch whose recipe starts with `dx` is a six-operator voice in text (`DxRecipeParser`/`DxRecipePrinter`), and the Sound drawer imports a user's SysEx bank (`sounds.pick_sysex`, `DxSysexParser`: 32-voice and single-voice dumps, header/length/checksum checked) as one `sounds/<bank>-<nn>-<voice>` recipe per voice:
  - NoDAW bundles no third-party banks.
- Gap analysis: [six-operator-fm.md](six-operator-fm.md).
- The `rings` kind (`crates/dsp/src/rings`) plays the resonator part of Mutable Instruments Rings (MIT C++ vendored in `crates/fx-sys/vendor/eurorack`, shim `nodaw_rings_shim.cpp`, one part per voice, per-handle random stream, allocation-free reset):
  - Its `rings/*` presets are tagged `modelled` (after recordings, before GM; excluded by `source=sampled`), and without native DSP it plays a Plaits model and reports `InstrumentSubstituted`.
- Sanity check, tuning and cost: [resonator.md](resonator.md).
- The `elements` kind (`crates/dsp/src/elements`) plays Mutable Instruments Elements (bow/blow/strike exciter into a modal resonator, shim `nodaw_elements_shim.cpp`, 1–4 parts per track, CC11 drives bow/blow, legato keeps the exciter running; `elements/*` presets tagged `modelled`, Plaits stand-in without native DSP) and the `granular` effect kind plays the Clouds granular processor (`crates/dsp/src/fx/granular*.rs`, shim `nodaw_clouds_shim.cpp`, 120 frames of reported latency, chorus stand-in reported as `EffectSubstituted`), reached by `mix <track> texture=0..1` (Mix drawer Advanced → Character).
- Both run at their native 32 kHz behind the allocation-free 2:3/3:2 polyphase resampler `crates/dsp/src/dsp/rational.rs` (36 frames each way).
- Sanity check, tuning and cost: [modal-voice-and-granular.md](modal-voice-and-granular.md).
- The `drum` kind (`crates/dsp/src/drums`, [factory-library.md](factory-library.md) "Drum synth") plays Plaits' drum models — the 808's analog or the 909's synthetic kick and snare (`kick.model`/`snare.model`), toms on the 808 kick, hats and cymbals on its hi-hat — with NoDAW's own clap and FM perc, 16-frame hit grid, faded choke, levels per pad peak:
  - Its kits are measured on a groove (`preset_levels`) and are `fallback` presets: search, shelves and the picker leave them out while a recorded kit is installed, a drums part without `sound=` plays the first installed recorded kit and `make_template` swaps a card's synth kit for the best recorded one.
- The `kit` kind (`crates/dsp/src/drums/kit.rs`) routes notes between the drum models and a sampler:
  - A patch `sample` source plays one pack WAV (`sound=sfx/lib/…` resolved by the compiler, `SampleSourceResolver`)
  - `PackFileLibrary` holds SFZ texts and WAVs registered in memory (the web worklet, tests, the parity fixture) and registered or portable SFZ play through the own subset where sfizz is absent
  - `make_sfx` varies a library base with `SfxLibraryRecipeConfig.ts`.
- Instruments and effects are factory-built trait objects (`traits.rs`): adding a voice, insert or bus FX means a new factory kind, never an edit to the engine loop.
- Performance: live playback takes loaded sampled instruments (sfizz, sampler, SoundFont, kit) over across plan swaps when their plan entry is unchanged (`engine/reuse`: handover on the audio thread, chased notes confirmed, the fading graph mirrors the owner's block), so an insert or mix change never reloads packs:
  - Offline renders (`OfflineRenderer`, analysis, loop and stem exports, via `Engine::render_tracks_in_parallel`) render tracks without track sidechains on the rayon pool, bit-identical to a serial pass (plugin tracks too: the workers carry the render's cancel flag), and every graph loads its instruments side by side, each track with its own insert chain, and the buses' chains side by side (`engine/parallel.rs`)
  - Sfizz shares per-voice modulation blocks (PATCHES.md #14) and preloads 1024 frames in export mode
  - `analysis.stems` splits the windows of a batch smaller than its workers (the whole-mix stems) over separate engines
  - Offline renders and the rayon pool run at nice 10 so playback keeps priority (`src-tauri/src/background.rs`)
  - `src-tauri/src/memory.rs` trims the glibc heap after offline jobs and retired graphs
  - The song view reads transport position and meters from `PlaybackTelemetryStore` (only the playhead, clock and meters re-render; the board content is its own compositing layer).
- RenderPlan TypeScript bindings under `src/Application/Audio/Types/**` are generated from `crates/dsp` by `ts-rs` (`cargo test` writes them), committed, and exempt from formatter/lint/knip gates — never edit them by hand.

## Score language and compiler

- `src/Domain/Music/**` holds the score language v0 (score model, theory, generators — pure TS).
- A `notes` clip shorter than its section repeats to the section's end like the generators (`NotesClipLoop`: one pass is its `|` bars or written length in whole bars; `performed` clips and `repeat=off` play once, the piano roll writes `repeat=off` when it writes fewer bars than the section), an occurrence clip (`track@section#n`) needs no template, and `mix.level` (added to the track's level), `mix.pan`, `mix.brightness` and `send.space` macros set the track's mix parameters in the compiler (`MixMacroValues`):
  - One rule (`MacroActivity`) decides which macros are live for the expansion's bindings and every edit's `inactiveMacros`.
- `src/Application/Audio/**` holds the RenderPlan compiler, plan differ, loop resolver and the playback session; audio analysis is still planned.
- The engine core lives in the workspace member `crates/dsp` (no Tauri dependencies, `libm` math, no allocations or locks on the process path); agent and score logic never move into Rust.
