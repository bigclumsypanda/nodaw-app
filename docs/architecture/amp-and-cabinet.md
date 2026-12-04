# Amp captures and cabinet IRs (`amp`, `cab`)

## At a glance

### Engine

- Amp captures and cabinet IRs: the `amp` effect kind (`crates/dsp/src/amp`) plays Neural Amp Modeler `.nam` captures in pure Rust — file versions 0.5–0.7.x, WaveNet A1/A2 with every 0.7 option (per-layer kernels and activations, gating, bottleneck, `layer1x1`/`head1x1`, groups, FiLM, `condition_dsp`, post-stack head), LSTM, ConvNet, Linear, Sequential and SlimmableContainer (`size`), weight order and arithmetic as NeuralAmpModelerCore (parity fixtures within 1e-5) — with the official plugin's levels (mono average in, `calibrate` against 12 dBu, −18 dB loudness normalization, both clamped to ±30 dB, 5 Hz DC blocker seeded at the model's resting output, `fast_tanh`):
  - Captures at another rate run behind a Kaiser polyphase bridge with reported latency and a delayed dry path.
- Bounds: 16 MiB / 2 M weights per file, 16 MiB of buffers claimed before allocating (`WeightReader::reserve`), 250 k weights per engine sample (scaled by the capture rate) and bounded prewarm work.
- The `cab` kind (`crates/dsp/src/fx/cab.rs`) convolves with a cabinet IR with zero latency (`dsp/convolution.rs`: 128-tap direct head plus uniform 128-frame overlap-save partitions on the own `libm`-twiddle FFT in `dsp/fft.rs`, bit-identical native/wasm where rustfft is not):
  - IRs (WAV, 8–384 kHz, at most 1.5 s read) are resampled to 48 kHz, trimmed (`trim`), cut at 16 384 taps with a fade, energy-normalized and refused when silent or non-finite
  - `stereo` off convolves the channel average once.
- Files reach the engine only as registered bytes — `AmpLibrary::register(path, bytes)`/`amp::inspect`, `CabLibrary::register(path, bytes, trim)`/`fx::cab::inspect`, `engine_register_amp`/`engine_register_cab` in the worklet — under content-addressed paths (`@project/amps/<sha8>-<name>.nam`, `@project/cabs/…`, library and pack files alike), since prepared models and IRs are cached by path.
- Cost (`amp_benchmark`, `cab_benchmark`): A1 standard about 2.3 % of a core and a 48 854-weight capture about 5.3 % since the convolutions sum whole chunks in registers (bit-identical, half the earlier row-by-row cost: A1 4 %, A2 3.4 %, A2 lite 0.7 %); an 8 k-tap stereo cab 0.3 %.

### Library, score and agent

- Amp and cabinet library: the score declares project captures and IRs (`amp <alias> = amp-<sha8>-<slug>.nam`, `cab <alias> = cab-<sha8>-<slug>.wav`, `ScoreGearParser`; the files are project assets `samples/amp-*`/`samples/cab-*` whose name carries their sha256 prefix (checked at registration), a declaration lives while a track names it (`ScoreGearCommandEditor.released`), registered under `@project/amps/`/`@project/cabs/` and refused files reported by `engine.register_project_samples` without blocking the open) and a track swaps its instrument chain's amp or cabinet with `amp=<alias>`/`cab=<alias>` (`none` drops that stage; `GearChainResolver` replaces the chain's Airwindows amp/cab slot, or puts an amp before the cabinet and a cabinet after the amp ahead of the chain's time effects, drops the chain's makeup once a stage changes, binds `sound.drive` to the capture's input and `sound.tone` to the cabinet's high cut, and keeps the chain's own stage with a `missing-gear` warning when a file is absent).
- The library (`Application/Gear`: `GearLibrary`, `GearSearch`, `GearAssigner`; native `gear.scan`/`pick_files`/`pick_folder`/`default_folder`/`read` in `src-tauri/src/commands/gear.rs`, cached by size and mtime, only listed files readable, only folders granted natively walked: the default, the content directory and folders picked in the dialog, `<app data>/gear-folders.json`) scans `<Documents>/NoDAW/Amps`, the folders of the `gear` preference and the installed gear packs (`pack.json` `gear` entries name each file and its tags; a pack holds instruments, models or gear).
- Ids are `amp/<slug>`/`cab/<slug>`:
  - `find_sounds source=amp|cab` lists them (every word, else the closest by words; tone type and gain read as words) and `browse_sounds path=amp|cab` lists them all, `set_sound amp=|cab=` (library id, declared alias, `none`, `default`) imports a file into the project and declares it in one Undo step, `write_tracks` takes declared aliases only.
- UI: the Sound tab's Amp and Cabinet rows (shown where a guitar or bass finish plays, the project holds captures or IRs, or the track names its own), the finish's own, none and the project's files as choices in view and the library as one searchable list by folder under a button (`GearPicker`, with Add files/Add folder/open/rescan; no dialog), the Plugins page's library section (folders, rescan, refusals) and an amp badge on the board.
- Bundled: `cabinets-cc0` (Jester's Brutal Pack, fifteen 4x12 IRs named by speaker and mic, CC0 handbook pinned by hash; `scripts/content/catalog/gear.mjs`, `build/gear-pack-builder.mjs`) and `amps-high-gain` (fourteen amp-only A2 captures of high-gain heads from VoLum, MIT, files pinned at a commit; the top gain stages, measured by their upper harmonics).

### NAM parity fixtures

- NAM parity fixtures: `pnpm nam:reference` (developer tool only; needs git and a C++20 compiler) fetches NeuralAmpModelerCore `0b3d3c9` (MIT) and Eigen at its submodule commit into `target/nam-reference/`, builds `scripts/nam/render_reference.cpp` against them and writes `crates/dsp/tests/fixtures/nam/` (generated models from `scripts/nam/fixture-models.mjs` covering every architecture and option, Core's example models with its license, and Core's output for the shared input), plus trainer-shaped A1 captures for `amp_benchmark` in `target/nam-reference/bench/`.
- Nothing it builds ships; the fixtures are committed.

The engine has the two halves of the pro guitar
chain: a Neural Amp Modeler capture (`.nam`) and a cabinet impulse response
(`.wav`). Both are pure Rust in `crates/dsp`, play identically in the native
build and the wasm worklet, and read the user's own files; the only bundled
files are CC0 cabinet IRs and MIT amp captures (last section).

## Where the files come from

The engine does no disk I/O. The app registers a file's bytes under the path a
plan names before that plan loads, as it does for project samples:

| Kind  | Register                                                       | Facts without keeping         |
| ----- | -------------------------------------------------------------- | ----------------------------- |
| `amp` | `nodaw_dsp::amp::AmpLibrary::register(path, bytes) -> AmpInfo` | `nodaw_dsp::amp::inspect`     |
| `cab` | `nodaw_dsp::fx::CabLibrary::register(path, bytes, trim)`       | `nodaw_dsp::fx::cab::inspect` |

The wasm worklet registers through `engine_register_amp` and
`engine_register_cab` (`crates/dsp-wasm`). Paths are content-addressed
(`@project/amps/<sha8>-<name>.nam`, `@project/cabs/<sha8>-<name>.wav`, and
the same shape for the user's library and pack files): the engine caches
prepared models and IRs by path, so a replaced file needs a new path.

## `amp`: Neural Amp Modeler captures

- **Formats:** file versions 0.5.0 – 0.7.x. A newer patch still loads; a newer
  minor or major is refused, as in Core.
- **Architectures:** WaveNet (A1 and A2) with every 0.7 option:
  - per-layer kernels and activations, all eleven activations;
  - gating none/gated/blended, bottleneck;
  - `layer1x1`/`head1x1` and grouped convolutions;
  - FiLM at all eight points;
  - `condition_dsp` and the post-stack head.
- **Other model kinds:** LSTM, ConvNet (with batchnorm), Linear (through the
  cabinet convolver), Sequential, and SlimmableContainer (`size` picks the
  submodel; `AmpInfo.sizes` lists the breakpoints).
- **Parity:** weight order and arithmetic follow NeuralAmpModelerCore
  `0b3d3c9`. `pnpm nam:reference` (developer-only) builds Core's reference
  renderer in `target/nam-reference/`. It writes the fixtures in
  `crates/dsp/tests/fixtures/nam/`: 14 generated models plus Core's examples.
  The worst relative error is 7.6e-6, and LSTM matches bit for bit.
- **Levels follow the official plugin:**
  - The stereo input is averaged to mono; stereo captures take both channels.
  - `calibrate` adds `12 dBu − input_level_dbu` to the input.
  - The output is normalized to −18 dB from `loudness`.
  - Both corrections are clamped to ±30 dB, because metadata is untrusted.
  - A 5 Hz DC blocker follows, starting from the model's resting output, so
    a start or seek has no step.
  - Tanh plays as Core's `fast_tanh`.
- **Captures at another rate** (44.1, 96 kHz …) run behind a Kaiser polyphase
  pair. The latency is reported (about 40 frames at 44.1 kHz) and the dry
  signal is delayed for `mix`.
- **Bounds:**
  - 16 MiB per file and 2 M weights.
  - 16 MiB of buffers and histories, claimed before anything allocates.
  - 250 k weights per engine sample, scaled by the capture's rate.
  - Prewarm work up to 2e9 weight-samples.
- **Engine contract:** prewarm runs once per (path, size) when the capture
  loads; `reset` copies the prewarmed state back. Hot loops run along time and
  are dispatched to AVX without FMA, so the stream stays bit-identical. A
  convolution sums a whole 64-frame chunk per output in registers (then 8,
  then single frames) in the plain weight order, so its result is the same
  bit for bit while the accumulator does not go through memory for every
  weight: about half the cost of the row-by-row loop.

Cost on a Ryzen 7 9700X, 128-frame blocks
(`cargo run -p nodaw-dsp --release --example amp_benchmark`):

The table was measured with the row-by-row loop; the register-blocked one
halves it on real captures (Windows 11, same CPU class): an A1 standard
capture 4.3 → 2.3 %, a 48 854-weight "complex" capture 11.5 → 5.3 %.

| Capture     | % of one core |
| ----------- | ------------- |
| A1 standard | 4.0           |
| A1 lite     | 2.2           |
| A1 feather  | 1.1           |
| A1 nano     | 0.45          |
| A2 full     | 3.4           |
| A2 lite     | 0.72          |
| LSTM 2 × 5  | 0.52          |

## `cab`: cabinet impulse responses

- **Convolver** (`dsp/convolution.rs`): a 128-tap direct head, then uniform
  128-frame overlap-save partitions computed one partition late, exactly when
  they are due. It has zero latency, and the output does not depend on how a
  caller cuts its blocks.
- **FFT** (`dsp/fft.rs`): our own radix-2 FFT, about 6× slower than rustfft,
  with twiddles from `libm` and only multiplies and adds. Native and wasm stay
  bit-identical; rustfft picks SIMD paths at run time and computes its
  twiddles with std trigonometry. The speed is acceptable because the
  whole cabinet costs well under 1 % of a core.
- **IR handling:**
  - Mono or stereo WAV (8–32-bit int or 32-bit float) at 8–384 kHz; at most
    1.5 s of source is read, then resampled to 48 kHz.
  - Non-finite samples and silent IRs are refused.
  - Leading silence is trimmed to 8 taps before the first sample within
    60 dB of the peak; `trim` off keeps the IR's own timing.
  - IRs are cut at 16 384 taps (≈ 341 ms) with a 10 ms fade, reported as
    `truncated`.
  - Energy is normalized, so swapping cabinets keeps the level.
- **Params:** `gainDb`, gentle `lowCutHz`/`highCutHz`, and `mix`. `stereo`
  off convolves the channel average once: a cabinet is one source, and it
  halves the cost.

Cost on a Ryzen 7 9700X, 128-frame blocks
(`cargo run -p nodaw-dsp --release --example cab_benchmark`):

| IR length | Mono % | Stereo % |
| --------- | ------ | -------- |
| 1 k taps  | 0.13   | 0.23     |
| 4 k taps  | 0.15   | 0.26     |
| 8 k taps  | 0.17   | 0.30     |
| 16 k taps | 0.20   | 0.38     |

## The library, the score and the agent

**Files.** The library scans `<Documents>/NoDAW/Amps`, the folders the user
adds (Plugins page → Amps and cabinets, or Add folder… under the Sound drawer's Amp and Cabinet lists;
the `gear` preference, up to 32) and the installed gear packs, natively. The
native side walks only folders it granted itself: the default folder, the
content directory and folders picked in its own dialog (remembered in
`<app data>/gear-folders.json`), at most 4 000 folders and 4 000 files a
scan (`src-tauri/src/commands/gear.rs`: `.nam`
inspected with `amp::inspect`, `.wav` IRs up to 2 MiB with `cab::inspect`,
results cached by size and modification time, broken files listed with the
reason). Only listed files can be read back. Files the user picks anywhere
join the library for the session (at most 256). Ids are
`amp/<slug>-<tag>` and `cab/<slug>-<tag>`, the tag eight hex digits of the
path's hash (sixteen on a collision), so a file keeps its id whatever else
is in the library and an id never moves to another file. A folder is read
up to 10 000 entries (a note says when it was cut). Each entry carries the
file's sha256: the Sound drawer names a project capture by the library file
with the same hash, never by a file of the same name.

**Project.** Choosing a file copies it into the project as
`samples/amp-<sha8>-<slug>.nam` or `samples/cab-<sha8>-<slug>.wav` and
declares it in the score:

```text
amp plexi = amp-1a2b3c4d-plexi-crunch.nam
cab v30 = cab-5e6f7a8b-v30-sm57.wav
track gtr sound=green-guitar/clean amp=plexi cab=v30 role=lead
```

`amp=`/`cab=` replace the stage the instrument chain already has (the
Airwindows amp or `Cabs2` slot of `guitar-crunch` and friends). A chain
without that stage gets it in signal order: an amp before the cabinet, a
cabinet after the amp, both ahead of the chain's chorus, tremolo, delay and
reverb (`bass-di` becomes compressor → Tube2 → capture → Cabs2). `none`
removes the stage; no key keeps the chain's own. Once a stage changes the
chain's makeup gain (measured with its own amp and cabinet) is dropped: the
capture's loudness normalization and the energy-normalized IR level the
track, with or without the automatic mix: a capture without `loudness`
metadata is measured once per parse on a standard DI phrase (three plucked
notes peaking near −10 dBFS, `AmpParams.normalise`, which the plan sets for
project captures; off, a capture keeps the plugin's unity level). The Sound
drawer shows the stages that play (`amp · plexi crunch`), with the capture's
Drive and the IR's Tone in place of the chain's own. `sound.drive` moves the capture's input level
(±12 dB, the capture is calibrated) and `sound.tone` the cabinet's high cut;
the Sound drawer offers both as controls. A declared file that is missing or
refused keeps the chain's own stage and warns `missing-gear`.

A declaration lives while a track names it: when the last track stops using
an alias (another file, `none`, the chain's own, the track removed) it goes
in the same Undo step, so the project saves only what it plays. Asset names
carry the first eight hex digits of the file's sha256, which the native side
checks when it registers the file; a file it refuses (wrong hash, unknown
name, broken capture) is reported and the project still opens.

**Agent.** `find_sounds source=amp|cab query=…` searches the library (name,
folder, tags and what a capture says about itself); `details` on an id tells
one file. `set_sound track=… amp=<library id | alias | none | default>`
imports and declares a library file and sets the track in one Undo step;
`write_tracks` takes declared aliases only. `read_track` returns the track's
amp and cab.

**Bundled.** `cabinets-cc0`: Jester's Brutal Pack by Bastian Karschewski
(Jester Dyne Productions), fifteen 48 kHz mono IRs of a modified Behringer
BG412S 4x12 (Celestion V30, Rockdriver Jr, Eminence DV-77; SM57, e606,
PDMIC75), dedicated CC0 in the pack's handbook (its PDF is pinned by sha256
in the catalog). The upstream files carry joke names; the pack names each
IR by what it captures (`4x12 V30, SM57 A`). Built by
`pnpm content:fetch --only cabinets-cc0` (`scripts/content/catalog/gear.mjs`,
`build/gear-pack-builder.mjs`): the files are copied unchanged under the
pack's names, and `pack.json` names each file and its speakers and
microphones as tags.

`amps-high-gain`: fourteen amp-only (DIRECT) Neural Amp Modeler
A2 captures of high-gain heads from VoLum ("Amp profiles by Lum",
github.com/guitarlum/VoLum), distributed under VoLum's MIT license
(`THIRD_PARTY_LICENSES.md`: "VoLum is distributed under the MIT License";
the captures are VoLum's own, not a third-party component). The files are
pinned one by one at a commit with their sha256 and copied unchanged, named
after amp and channel (`Diezel Herbert Mk1, channel 4`); the MIT notice is
the pack's `LICENSE.txt`. Each head's channels are gain stages; the pack
takes the upper ones, chosen by measurement (the share of upper harmonics a
two-tone DI-level signal gets rises with the channel): Diezel Herbert 3–4,
Fryette Deliverance 3–4, H&K TriAmp 4–5, Soldano SLO100 3, Marshall JVM OD1
5–6, Lichtlaerm Prometheus 3, Brunetti XL 2 3, Marshall 2204 6, JMP 2203 x,
Orange OD120 4. Being amp-only they play before a cabinet IR
(`cabinets-cc0` or the chain's own cabinet). TONE3000 captures carry a
per-tone license (some CC0/CC-BY) but are reached only through an account;
users add their own.

**Decisions.** The built-in guitar chains keep Airwindows `Cabs2`: a song
written before a gear pack was installed must sound the same afterward, and
the bundled IRs are one voicing (4x12 metal). Users and the agent put a
bundled IR on a track with `cab=`. Per-file Freesound IRs were not added: no
candidate came with a per-file CC0 statement that could be pinned like the
handbook. A capture without `loudness` metadata is normalized by the
engine's own measurement; it may differ from a trainer's `loudness` by a few
dB, which the automatic mix's trim absorbs.

**Retention.** A tried and replaced capture or IR stays in memory and the
engine while it is one of the four most recent no song declares (Undo can
put it back); older ones are released. A capture added while the user
switched songs is refused (the stamp is checked after the native side
registered it).
