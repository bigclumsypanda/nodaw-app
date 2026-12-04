# Faust → Rust

## At a glance

- Faust DSP: curated `.dsp` sources live in `crates/dsp/faust/` with `manifest.json` (pinned Faust 2.88.0 and its libraries, allowed licenses, every reached library function with its license).
- `pnpm faust:generate [--check]` (developer tool only; `FAUST=<faust binary>`, `FAUST_LIBRARIES=<the release's libraries/>`) compiles them against a license-guarded copy of the libraries (any definition without an allowed license is renamed, so using it fails the compile), checks the embedded license metadata against the manifest and the generated code against the engine contract (no allocation, mutable globals, locks, FFI or unsafe; float intrinsics routed to `libm`; plain f32/i32 fields), and writes `crates/dsp/src/faust_gen/` — committed so no build needs Faust, exempt from rustfmt/clippy through the attributes on `mod faust_gen`, never edited by hand.
- Runtime types and the zeroed heap allocation of the structs: `crates/dsp/src/faust.rs`.
- Probes: the VA voice's `filter.mode = ladder` (`ve.lowpassLadder4`, `synth/ladder-bass`) and the `chorus-hall` reverb space (JPverb); a waveguide clarinet probe was removed after a listening test.
- Both are pure Rust and play identically in `dev:web`; `tests/faust_probes.rs` and `tests/reverb.rs` cover them, `cargo run -p nodaw-dsp --release --example faust_probe_benchmark` measures them.

NoDAW compiles a curated set of Faust library DSP into plain Rust at development time. The Faust compiler is a developer tool only: the generated code is committed, builds never need Faust, and nothing from Faust ships except the compiled DSP. This is separate from the planned sandboxed "expert DSP" mode (user-written Faust compiled to WASM), which this pipeline does not provide.

## Layout

| Path                             | What                                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crates/dsp/faust/*.dsp`         | Curated sources, one per generated module. They import `stdfaust.lib` only.                                                                       |
| `crates/dsp/faust/manifest.json` | Pinned compiler and libraries, compiler flags, allowed licenses, and per source every library function it reaches with its license.               |
| `scripts/generate-faust.mjs`     | `pnpm faust:generate [--check]`: license gate, compile, contract check, post-processing, writes the modules.                                      |
| `crates/dsp/src/faust_gen/`      | Generated and committed (`@generated` header; never edit by hand). `mod faust_gen` carries `#[rustfmt::skip]` and the lint allowances.            |
| `crates/dsp/src/faust.rs`        | Runtime the generated code expects (`F32`, `ParamIndex`, `UI`, `Meta`) and `boxed::<T>()`, which allocates a generated struct zeroed on the heap. |

## Setting up the compiler

The pinned compiler is Faust 2.88.0 (`faust-2.88.0.tar.gz`, sha256 in the manifest) with the libraries from its own release (`grame-cncm/faustlibraries` f1d729e). **Do not use the Faust package of Ubuntu 26.04 (2.81.10):** its `physmodels.lib` carries no license at all. GRAME added the LGPL-with-exception header to it, and to seven other files, only in September 2026 (faustlibraries 85368ff). The script refuses any other compiler version.

Only the Rust and C++ backends are needed, so the build needs neither LLVM nor sudo:

```sh
curl -LO https://github.com/grame-cncm/faust/releases/download/2.88.0/faust-2.88.0.tar.gz
tar xzf faust-2.88.0.tar.gz && cd faust-2.88.0/build
# backends/nodaw.cmake: CPP_BACKEND and RUST_BACKEND = COMPILER, everything else OFF
# targets/nodaw.cmake: INCLUDE_EXECUTABLE ON, everything else OFF
mkdir nodaw-build && cd nodaw-build
cmake -C ../backends/nodaw.cmake -C ../targets/nodaw.cmake -DUSE_LLVM_CONFIG=off -DINCLUDE_LLVM=OFF -DCMAKE_BUILD_TYPE=Release ..
make -j  # about 20 s on 16 cores
FAUST=$PWD/../bin/faust pnpm faust:generate
```

`FAUST_LIBRARIES` defaults to the `libraries/` folder of the same source tree.

## License gate

Each Faust library function has its own license. It comes from a `declare <fn> license "…"` line, otherwise from its file's GRAME header (LGPL-2.1-or-later with the Faust exception, which leaves the compiled code under any license), otherwise from nothing at all (`tubes.lib`, and the undeclared helpers of per-function files such as `filters.lib`). The faustlibraries tree holds 33 `GPL-3.0-only`, 2 `AGPL-3.0-only` and 10 plain-LGPL declarations. The gate works in three layers:

1. **Guarded libraries.** The script copies the libraries and renames every column-0 definition whose license is not in `licences.allowed`. Using such a function, however indirectly, then fails the compile with `undefined symbol`. Library and environment aliases stay untouched.
2. **Metadata.** Faust embeds `<lib>/<fn>:license` for every declared function the code reaches. Each one must be allowed and listed in the manifest with exactly that license. The manifest's direct calls are also checked against the library sources (alias → file, license).
3. **Runtime re-check.** `tests/faust_probes.rs` reads the same metadata from the committed code and checks it against the manifest.

Verified failures (each run with `--check`):

| Source                                             | Result                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `co.FBFFcompressor_N_chan` (GPL-3.0-only)          | `undefined symbol : FBFFcompressor_N_chan`                                                |
| `fi.lptau` (`filters.lib`, no license)             | `undefined symbol : lptau`                                                                |
| `tu.T1_12AX7` (`tubes.lib`)                        | `undefined symbol : tu`                                                                   |
| `ve.moogLadder` (allowed, but not in the manifest) | "reaches vaeffects.lib/moogLadder (LicenseRef-STK-4.3), which the manifest does not list" |

Attribution: JPverb and `lowpassLadder4` are MIT, and the `filters.lib` sections are STK 4.3 (Julius O. Smith III). Both are in `THIRD_PARTY_NOTICES.txt`.

## Engine contract

Compiler flags are `-lang rust -single -it -rnt -rnlm -ftz 1`:

- `-it`: inline tables live in the struct (no `static RwLock` tables).
- `-rnt`: no `FaustDsp` trait, so no `faust-types` dependency (that crate's last release was in 2024).
- `-rnlm`: no FFI to the system libm.
- `-ftz 1`: denormals flushed by an `abs(x) > FLT_MIN` test.

The script then rejects anything that breaks the engine contract:

- allocation, mutable globals or interior mutability, locks, FFI or `unsafe`;
- `std` paths and float intrinsics outside `libm`. Every `F32::sin/exp/tan/floor/…` is rewritten to `libm`; `min`/`max` stay because they are exact in core.

Every struct field must be an f32/i32 scalar or array, which makes the zeroed allocation in `faust::boxed` sound. Read-only constant tables (JPverb's prime table) are allowed.

The generated `compute` takes `&[impl AsRef<[f32]>]`. Wrappers pass stack arrays: no allocation, no per-call setup beyond the control-rate (`fSlow`) values. `instance_clear` is the deterministic reset (it does not rebuild tables). A control change at a fixed point of the stream keeps the output independent of block splits.

Findings while building this:

- **Rust backend bug in Faust 2.88:** `-ftz 2` emits `(-x.to_bits().cast_signed())`, which Rust parses as an integer negation of the bits: debug builds panic on overflow and release builds flush wrongly. `-ftz 1` is exact. The script rejects the pattern.
- `os.osc` keeps a 64k-entry sine table **per instance** (256 KB, recomputed on every `init`); `os.oscs` (a recursive sine) avoids it.
- `new()` returns the struct by value. JPverb is 2.25 MB, too big for an audio or wasm stack, hence `faust::boxed`.

## The probes

| Probe         | Faust source                                                  | Where it plays                                              | Per instance |
| ------------- | ------------------------------------------------------------- | ----------------------------------------------------------- | ------------ |
| Ladder filter | `ve.lowpassLadder4` (MIT), cutoff as a per-sample audio input | VA voice `filter.mode = ladder`, preset `synth/ladder-bass` | 76 B         |
| JPverb        | `re.jpverb` (MIT)                                             | reverb space `chorus-hall`                                  | 2.25 MB      |

Wrapper notes:

- **Ladder.** The voice's resonance (0.5..8) maps to ladder feedback (0..3.9), and half of the pass-band loss 1/(1+k) is given back in dB. Measured on a saw at 500 Hz: the pass band is within 4 dB of the SVF, and 2 octaves up it is more than 18 dB deeper than the SVF.
- **JPverb.** `room` moves the T60 (1.6–4.5 s, geometric) and the size (1.0–1.8). Measured RT60: 2.1 / 3.5 / 5.8 s at room 0 / 0.5 / 1. The wet gain is −7.2 dB, matching the FDN's impulse energy.

## Numbers (Ubuntu, 16 cores, release)

CPU, each instrument built through the factory and rendered alone (`faust_probe_benchmark`); reverb spaces from `fx_benchmark`:

|                                                        | ns / frame       | % of one core   | worst 256-frame block |
| ------------------------------------------------------ | ---------------- | --------------- | --------------------- |
| VA 4 voices, SVF                                       | 776.7            | 3.73            | 298 µs                |
| VA 4 voices, ladder                                    | 858.4            | 4.12            | 291 µs                |
| reverb `chorus-hall` (JPverb)                          | 182              | 0.87            | 71 µs (reset 16 µs)   |
| reverb `plate-dark` / `hall` / `cathedral` (CloudSeed) | 401 / 844 / 1234 | 1.9 / 4.0 / 5.9 | 561 / 680 / 1043 µs   |
| reverb `galactic` (Airwindows) / `fdn`                 | 51 / 17          | 0.24 / 0.08     | 37 / 18 µs            |

Parity and size:

- `pnpm check:wasm` is bit-identical native/wasm for the fixture with both probes, at 1/64/512/1024/4096-frame blocks.
- Code size with the three original probes: wasm +50.4 KB (1 796 202 → 1 846 619 bytes, +2.8 %); native example binary +69.8 KB (+1.1 %). The generated sources were 389 (clarinet, since removed) + 216 + 1 839 lines.

Sound, decided by metrics (no listening test): `pnpm bench:sound --label nodaw99-probes` on scores that change only the sound under test, with Audiobox production quality / content enjoyment (1..10):

| Same 808 groove   | PQ / CE   |
| ----------------- | --------- |
| synth/ladder-bass | 7.5 / 6.6 |
| synth/reese-bass  | 7.6 / 6.7 |
| synth/sub-bass    | 7.7 / 6.5 |
| synth/acid-bass   | 7.4 / 5.2 |

The ambient cue scores the same with every space (chorus-hall 7.6 / 6.2, plate-dark 7.6 / 6.3, hall 7.6 / 6.2, galactic 7.7 / 6.1, fdn 7.6 / 6.3): the perception model does not separate reverbs, and the RT60/energy tests above are the real check.

## Effort and awkward parts

- **Parameter mapping:** Faust controls are sliders indexed by the generator (`faust_gen::<probe>::params::FREQ`). A control is read once per `compute`, so per-sample modulation has to be designed into the source as an audio input (the ladder's cutoff). Per-block controls cost nothing.
- **Polyphony** is the wrapper's job. The Rust backend has no voice allocator (Faust's `[nvoices]` polyphony is a C++ architecture feature), so voice pools, legato and stealing are written once per family in Rust, as for Rings and Elements.
- **Tuning and level** of physical models need the same measurement loop as any instrument (pitch correction, preset calibration).
- A new probe costs a `.dsp` file, its manifest entry, a small wrapper behind `Instrument`/`Effect`, and tests. The first three probes took about a day including the pipeline.

The third probe, a `physmodels.lib` waveguide clarinet (instrument kind `waveguide`, preset `waveguide/clarinet`), was removed after a listening test: it scored like the recordings, but its sound was rejected. With it went the only LGPL-with-exception code the pipeline compiled.
