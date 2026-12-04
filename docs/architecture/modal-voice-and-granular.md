# Modal voice (`elements`) and granular texture (`granular`)

NoDAW plays two more Mutable Instruments modules (Emilie Gillet, MIT for the
STM32 firmware). Elements becomes the `elements` instrument: a bow, blow and
strike exciter in front of a modal resonator. Clouds becomes the `granular`
effect: a granular processor used as a track insert. The original C++ is
wrapped, not ported, as decided for Rings.

## Source and wrapping

- **Vendored subset:** `crates/fx-sys/vendor/eurorack`, at the same eurorack and
  stmlib revisions as Rings. The Elements and Clouds files are verbatim; the 52
  files were compared byte for byte with a fresh clone. Provenance and the
  stmlib extras (atan, rsqrt, shy_fft, buffer allocator) are listed in
  `NODAW.txt`.
- **No Rust port exists.** Only Plaits and its DX7 engine have been ported
  (crates.io, GitHub and the web searched on 7 October 2026). The other
  Elements and Clouds builds found are the original C++ compiled to WebAssembly
  or Max.
- **Sample rate.** Both modules run at their native 32 kHz. Coefficients were
  not re-derived for 48 kHz. `crates/dsp/src/dsp/rational.rs` provides an
  allocation-free 2:3 / 3:2 polyphase resampler:
  - a 145-tap Kaiser FIR at 96 kHz, cut off at 14.5 kHz;
  - flat to about 13 kHz and at least 70 dB down from 16 kHz;
  - a constant delay of exactly 36 frames at 48 kHz in each direction.

  `rubato` was not used, because its resamplers allocate when their buffers
  change size.

- **Elements shim (`native/nodaw_elements_shim.cpp`):**
  - One handle is one part (one voice) plus its reverb memory.
  - Reset restores a byte image taken after initialization, so it never
    allocates.
  - Upstream relies on zeroed static storage for one member that `Init` leaves
    unset (`Part::panic_`), so the shim builds every handle on zeroed memory
    (`nodaw_new_zeroed`; `new X{}` runs the empty constructors without
    zeroing, which read garbage under the MSVC heap).
- **Clouds shim (`native/nodaw_clouds_shim.cpp`):**
  - The processor and both of its buffers (118 784 + 65 408 bytes) live inside
    the handle.
  - Quality is set to 16-bit stereo, the granular mode is used, and the seed is
    deterministic.
  - `Prepare()` runs before every 32-frame block, as on the module.
- **Random streams.** Each handle has its own random stream: stmlib's state is
  `thread_local`, and each shim loads and saves it around every call. A voice
  or an effect therefore sounds the same on any thread, whatever renders beside
  it.
- **Without native DSP** (wasm, `dev:web`), substitutes play and the engine
  reports the substitution:
  - the modal voice plays the Plaits modal engine (`InstrumentSubstituted`);
  - the granular effect plays a four-voice chorus (`EffectSubstituted`).

## Sanity check against a reference build

**Method.** The unmodified upstream sources were compiled with `g++ -O2 -DTEST`
into standalone programs. Each program initializes the part or processor at
32 kHz, seeds stmlib's random state and writes 96 000 samples for fixed
controls. The same controls then ran through the shims with the same seed.

| Module   | Setting                                              | Result        |
| -------- | ---------------------------------------------------- | ------------- |
| Elements | bowed (bow 0.8, contour 0.5, note 57)                | bit-identical |
| Elements | blown (blow 0.7, flow 0.4, note 69)                  | bit-identical |
| Elements | struck (strike 0.9, mallet 0.3, note 48)             | bit-identical |
| Clouds   | position 0.5, size 0.5, density 0.7, wet, spread 0.5 | bit-identical |
| Clouds   | +7 semitones, size 0.8, density 0.4, feedback 0.5    | bit-identical |
| Clouds   | −5 semitones, density 0.9, reverb 0, frozen          | bit-identical |

## Elements as an instrument

`crates/dsp/src/elements` builds a voice pool from 1–4 parts:

- Voices are mixed at 32 kHz in 16-sample blocks, then resampled to 48 kHz.
  The result is carried across engine buffers, so the output does not depend
  on the block size.
- The instrument reports 36 frames of latency, which the engine compensates.

How performance data drives the voice:

- **Velocity:** strike strength and level.
- **CC11 (expression):** the bow and blow levels, so the phrasing curves make
  bowed and blown parts breathe.
- **CC1:** timbre.
- **Legato and slurred notes, mono presets:** the gate stays open and the pitch
  glides, so the bow or breath keeps running.
- **Sustain pedal:** holds released voices.

**Tuning.** Bowed and struck voices hold A2–A6 within 2 cents. The blown tube
pulls the pitch with its flow and timbre, so blown presets are measured one by
one (`elements_presets_hold_the_score_pitch`, ±15 cents). The breathy flute's
fundamental fades below its register (79 cents off at A2), so it declares a
playable range starting at A3.

## Granular texture

The `granular` effect gathers 48 frames, resamples them to 32, processes them
and resamples back:

- Its fixed latency is 120 frames (2.5 ms: the gathered block plus both
  resamplers). The engine compensates it, and exports trim it.
- Grains, feedback and the module's own reverb outlive the part, so the
  silence-held offline tail keeps them in an export.
- The module halves its output for its codec and crossfades dry and wet at
  equal power. A fixed ×2√2 output gain brings the dry path back to unity.

**Score control.** `mix <track> texture=0..1` adds the insert with a fixed
grain setting (`TEXTURE_GRAINS`) and a wet amount of up to 0.5:

- The module's post-gain and feedback lift the track by about 3 dB at
  `texture=1`; the compiler takes `3 dB × texture` off (`textureCompensationDb`).
- Texture sits beside `drive`, `width`, `punch` and `echo` in the Mix drawer's
  Advanced popover (Character section), so it is editable without the score.

A patch-graph node was not chosen. The patch vocabulary builds sounds, while
texture is a mix decision, like echo.

## Cost

Release build, one core:

| Load                                    | Cost                               |
| --------------------------------------- | ---------------------------------- |
| One sustained Elements voice            | 1.0 % of a core (100× realtime)    |
| Full pool of 4 sustained voices         | 2.4 % of a core (42× realtime)     |
| Granular insert (density 0.9, feedback) | 0.45 % of a core (93 ns per frame) |

- **Elements per-voice budget:** 1 % of a core. Polyphony is capped at 4 per
  track (`MAX_ELEMENTS_VOICES`). Idle voices stop after their tail falls
  silent.
- **Granular:** the worst 256-frame block is 0.8 % of its budget. It is held to
  the reverb's budget of 10 % (`fx_benchmark`).
- **Full benchmark:** the instrument benchmark with a modal pool added renders
  8.7× realtime (10.5× before).
- **Allocations:** none on the process path or in reset; the `alloc-guard`
  count stays unchanged.

## Catalog

Ten presets live in `SoundPresetsElementsData.ts`: bowed string, bowed bass,
breathy flute, pan pipe, blown bottle, bowed vibraphone, glass harmonica, drone,
struck metal and gut pluck.

- **Honest descriptions.** They say these are expressive modeled tones, not
  recordings.
- **Search ranking.** All are tagged `modelled`. `find_sounds` ranks them after
  recordings and before General MIDI; `source=sampled` excludes them.
- **Macros:** `brightness`, `decay` (damping), `material` (geometry),
  `character` (position) and, on bowed and blown voices, `breath` (exciter
  timbre) and `swell` (envelope contour).
- **Levels.** Levels are measured by `preset_levels`, and `preset_macros`
  proves every macro audible.

The ambient and orchestral reference songs play one modal voice and one
texture each (benchmark label `elements-clouds`). There were no listening
checks; decisions follow the metrics.
