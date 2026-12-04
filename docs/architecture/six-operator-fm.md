# Six-operator FM (`dx`) — gap analysis and decision

NoDAW turns the six-operator voice that ships inside the vendored Plaits port
(`vendor/mi-plaits-dsp/src/fm`, MIT) into a played instrument (`crates/dsp/src/dx`).
This page records what the core does as an instrument, what it does not, and why
no second FM implementation (`msfa`) was added.

## What the vendored core provides

| Area         | Core behavior                                                                                                                                                         | Instrument use                                           |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Algorithms   | All 32 classic algorithms, compiled into chained renderers; multi-operator feedback loops (algorithms 4 and 6) handled                                                | Used as is                                               |
| Operators    | Sine phase modulation, per-operator level, coarse/fine ratio, ±7 detune, fixed frequency (1/10/100/1000 Hz × fine, the classic formula)                               | Used as is                                               |
| Envelopes    | Four-rate/four-level operator and pitch envelopes, block-rate (24 samples), with the classic quirks (log-shaped attack, jump above level ~6.7, faster attack plateau) | `render_scaled(…, 1, 1)` plays the patch's own rates     |
| Scaling      | Velocity sensitivity (cube-root curve), keyboard rate scaling, keyboard level scaling with the four curves and break point                                            | Used as is                                               |
| LFO          | Six waveforms (incl. sample-and-hold), delay, pitch/amplitude depth, pitch and amplitude sensitivity, key sync                                                        | One LFO per voice (delay restarts per note)              |
| Feedback     | `2^fb / 512` of the feedback operator's own output, as on the hardware (scales with that operator's level)                                                            | `character` moves feedback and that operator's level     |
| Patch format | Unpacks the packed 128-byte bank voice; field ranges masked and clamped                                                                                               | SysEx import maps both dump formats onto the same fields |

The instrument adds what the macro-oscillator engine never needed: a voice pool
(1–16), note-on/off with velocity per voice, a restrike block for stolen voices,
sustain pedal, pitch bend, the modulation wheel on the LFO pitch depth, legato,
glide and a mono mode, plus the macros (`brightness` = modulator levels through the
core's own brightness input, `attack`/`release` = carrier rates moved toward a slow
swell or a long tail, `character`, `motion` = LFO vibrato and a modulator sweep).

## Measured

- **Tuning:** a single-carrier patch sounds within ±3 cents of A2–A7 without any
  correction (`dx_instrument::a_sine_patch_sounds_at_the_note_from_a2_to_a7`), so
  presets carry `pitchCents: 0`. (The Plaits macro engines 2–4 need a +1200-cent
  correction in `crates/dsp/src/plaits`; the voice played directly needs none.)
- **CPU:** 16 held voices of `fm/tine-keys` render at 62× realtime on one core
  (1.6 % of a core including the engine's safety stage; about 0.07 % per extra
  voice). No allocation on the process path (`dx_instrument` under `assert_no_alloc`).
- **Determinism:** block-size invariant and native/wasm bit-identical (parity
  fixture track `dx`); the sample-and-hold LFO draws from a per-instrument stream.

## Gaps found and what was done

| Gap                                                                                                           | Effect                                                                                                                                                         | Resolution                                                                 |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `render` derives envelope speeds from Plaits' morph knob                                                      | Patches would play with stretched attack/release                                                                                                               | `render_scaled` (vendored change, `NODAW.txt`)                             |
| No query for the feedback operator                                                                            | `character` could only change feedback steps, inaudible on quiet feedback operators                                                                            | `is_feedback_source` (vendored change)                                     |
| Envelope design is constant-time, not the hardware's exponential stages                                       | Jumps into the release mid-stage and very slow rates differ slightly from the original; release rates above ~45 already sound like a cut (6 dB per level step) | Accepted; the macros move rates toward targets instead of by fixed offsets |
| Keyboard level scaling break point uses `note − bp − 15` (the hardware reference is about 6 semitones higher) | Imported patches with deep level scaling tilt a few semitones early                                                                                            | Accepted; audible only on extreme scaling depths                           |
| One LFO per voice instead of one global LFO                                                                   | Delayed vibrato restarts per note (often preferable); free-running global LFO beating across chords is not reproduced                                          | Accepted                                                                   |
| No aftertouch, breath or foot controller routing                                                              | Imported patches lose those performance assignments                                                                                                            | Out of scope (NoDAW has CC1/CC11/CC64 and bend)                            |
| No anti-aliasing at high notes with large modulation indices                                                  | Same as the hardware and `msfa`                                                                                                                                | Accepted; presets keep high modulators keyboard-scaled down                |

## Decision

**The vendored core is sufficient.** Every listed difference is small, documented
and either fixed in two short vendored changes or accepted. `msfa`
(`google/music-synthesizer-for-android`, Apache-2.0, archived) would add a second,
unmaintained C++/Java-derived FM implementation for the envelope-shape difference
alone, without a proven audible gap on the factory set; it is not taken. Dexed
(GPL-3.0) is never used.

The 4-operator `fm` kind is removed: the 29 six-operator presets cover every role
its 16 presets played (e-pianos, mallets, bells, basses, brass, pads, leads, organ,
metallic percussion).

## Listening note

There was no A/B listening. The factory presets were leveled
by `preset_levels`, every macro proven audible by `preset_macros`, and the
synthwave and lo-fi reference songs use the `dx` e-pianos and basses (benchmark
label `dx`).
