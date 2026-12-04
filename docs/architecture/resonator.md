# Modal/string resonator (`rings`)

NoDAW plays the resonator part of Mutable Instruments' Rings (Emilie Gillet,
MIT for the STM32 firmware) as the `rings` instrument kind. The original C++ is
wrapped, not ported.

## Source and wrapping

- Vendored subset: `crates/fx-sys/vendor/eurorack` (eurorack
  `08460a69a7e1f7a81c5a2abcc7189c9a6b7208d4`, stmlib
  `e3bd7c9cc00e4364166f9905c0509b6ffd0535ec`); provenance and the one local
  change are in `NODAW.txt`. No Rust port of Rings exists (crates.io and GitHub
  searched on 7 October 2026; only Plaits has been ported).
- Built by `crates/fx-sys/build.rs` with `TEST` defined (portable C++ in place of
  the module's ARM assembly), into the same native library and allocation guard as
  the Airwindows and CloudSeed code.
- Shim: `crates/fx-sys/native/nodaw_rings_shim.cpp`. One handle is one part with
  polyphony 1; reset restores a byte image taken after initialization and clears
  the reverb memory, so it never allocates. The random stream (plucker and string
  noise) is per handle: stmlib's state is `thread_local` and the shim loads and
  saves it around every call.
- Instrument: `crates/dsp/src/rings` pools 1–4 parts as voices, so velocity
  (level and strike hardness) and note-off damping stay per note. The part runs
  24-frame blocks; the mixed block is carried across engine buffers (block-size
  invariant). A 2 ms fade-in after each strike rounds the excitation's
  single-sample spike, which otherwise set the peak 20+ dB above the note's
  loudness.
- Builds without native DSP (wasm, `dev:web`) play the Plaits modal or string
  engine with mapped controls and report `InstrumentSubstituted`.

## Sanity check against a reference build

Method: the unmodified upstream sources (fresh clone, stmlib at the submodule
commit) were compiled into a standalone program with `g++ -O2 -DTEST`, which
initializes a part, seeds stmlib's random state, strikes once with the internal
exciter and writes 96 000 stereo samples. The same parameters ran through the
vendored build via `fx_sys::nodaw_rings_process` with the same seed.

| Model               | structure / brightness / damping / position / note | Result        |
| ------------------- | -------------------------------------------------- | ------------- |
| modal               | 0.25 / 0.5 / 0.7 / 0.3 / 57                        | bit-identical |
| modal               | 0.7 / 0.8 / 0.9 / 0.2 / 69                         | bit-identical |
| sympathetic strings | 0.4 / 0.6 / 0.8 / 0.5 / 50                         | bit-identical |
| string              | 0.1 / 0.7 / 0.75 / 0.3 / 45                        | bit-identical |
| string              | 0.6 / 0.4 / 0.6 / 0.7 / 64                         | bit-identical |
| FM voice            | 0.3 / 0.5 / 0.6 / 0.5 / 60                         | bit-identical |

The wrapper therefore adds no change to the DSP; the VCV Rack modules built from
this code would sound the same for the same controls.

## Tuning

Measured A2–A7 per model (`rings_instrument::every_model_sounds_at_the_note_from_a2_to_a7`,
±15 cents):

- **Modal:** exact (≤0.5 cents).
- **Sympathetic strings, string:** about 7 cents sharp (loss/dispersion filters in
  the delay line); corrected by −7 cents. The dispersive string also falls about
  13 cents flat from A6 to A7, where its delay line is only ~14 samples long;
  corrected linearly above A6. A dark string (brightness below ~0.6) loses its
  fundamental at A7 to the loss filter, so the test plays it bright.
- **FM voice:** exact with neutral feedback (`position` 0.5); feedback below 0.5
  bends the modulator's pitch by design.

## Cost

Release build, one core: 4 voices of the modal model 40× realtime (2.5 % of a core),
sympathetic 48×, string 89×, FM 114×; about 0.5 % of a core per modal voice. No
allocation on the process path or in reset (`alloc-guard` count stays unchanged);
the worst 128-frame block of a full pool stays far inside its 2.67 ms budget even in
a debug build.

## Catalog

Fourteen presets (`SoundPresetsRingsData.ts`): marimba, vibraphone, glass bells,
tubular bell, kalimba, steel pan, metal hits, glass pad, harp, koto, nylon pluck,
sitar drone, dulcimer, FM bell. All are tagged `modelled`: `find_sounds` ranks
them after recordings and before General MIDI, and `source=sampled` (or a request
for a real recording) excludes them, by design. Macros: `brightness`,
`decay` (held damping), `release` (damping after note-off), `character`
(strike/pickup position from the edge to the center — the mode weights mirror
around the center) and `material` (structure).

The presets are leveled by `preset_levels` and every macro is proven audible
by `preset_macros`. After a listening test the glass
pad, glass bells, singing bowl, tubular bell, metal hits, kalimba and pizz bass
presets were deleted ([factory-library.md](factory-library.md)).
