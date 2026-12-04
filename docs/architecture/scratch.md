# Scratching and tape stops

## At a glance

- Scratching and tape stops: a `scratch` clip's pattern is turntable gestures (`baby`, `forward`, `chirp`, `transformer`, `flare`, `scribble`, `tear`, `backspin`, `tapestop`, `rewind`, `spinup`, `play`; `ScratchClipExpander`, `ScratchClipParams.ts`: `sample=` a sound id — a one-shot's file, any other sound played into a record with `notes=` (`ScratchRecordSource`, engine `VinylSource::Rendered`, rendered when the deck is built and cached) — or `take:<take>` with `stem=` or `asset:<generated sample>`, else the track's sound — a track whose clips are all scratch clips may have no sound — `from=` seconds or `<n>b`, `depth`, `speed`, `gain`), each a speed and crossfader curve (`ScratchGestureCurves`, triangular hand strokes, `startOffset` keeps backwards moves after the cue) in `PerformedScore.scratches`:
  - `ScratchTrackResolver` compiles a track's gestures into the `vinyl` instrument (`crates/dsp/src/vinyl.rs`: ≤16 sources, cues, piecewise-linear speed with the needle position computed analytically per frame, fader up to 4; level follows `|speed|` below 1; reads through `dsp::varispeed` — Catmull-Rom up to 1×, above it the band-limited copy at `2^⌊log2 s⌋` through a windowed sinc at the remaining `1/s'` —; a deck without recordings is silent; the plan validator reads `vinyl` params as typed `VinylParams` (16 sources, 32 768 points per curve) instead of the generic 1024-entry budget; a scratch track has only scratch clips and no scratch clip sits on a layer (`ScratchTrackRules`), no sound default chain plays on it and its `sound.*` macros reach only its own `chain=`/`amp=`/`cab=` (`ScratchTrackRules.soundTargets`); generated samples a scratch clip plays are kept and saved (`GeneratedSampleRetention`) and its `sample=` pack is locked; sources from `InstrumentFactory::sample`, the app adding `@takes/`; a take stem is prepared from the cue like a `warp=off` audio clip).
- `fx <target> = tapestop @<bar>[.<beat>],… beats= curve=` (`FxStopPositions`, `SongBarTimeline`, engine `fx/tapestop.rs`: a ring read at `(1 − u)^curve`, a 10 ms fade back) stops any track, bus or the master:
  - `find_sounds` adds `scratchSources` for a scratching request
  - The Sound drawer lists a scratch track's records and the Clip drawer edits scratch clips as text
  - MIDI export leaves `vinyl` tracks out
  - The parity fixture's `sc` track covers both.

A **scratch track** plays a record deck: a short recording — a vocal phrase from a take, a stab, a
generated sample — is moved back and forth at a changing, signed speed behind a crossfader, as a
turntablist does. The same reader slows any track (or a bus, or the master) to a halt with the
**tape stop** effect.

## Score

```text
track scr role=fx
scr chorus scratch "baby . chirp chirp | transformer*2 . backspin" sample=sfx/lib/impact/heavy-1 from=0.2 depth=0.6 speed=1.5
scr bridge scratch "baby - forward ." sample=take:B stem=vocals from=12.4
fx keys = tapestop @16.3,32 beats=2 curve=1.5
```

- A `scratch` clip's pattern is gestures in the usual step notation (`.` rests, `-` holds the gesture
  before, `|` bars, `*n` repeats within a step); it loops over its section like the generators
  (`ScratchClipExpander`). Gestures (`ScratchGestures.ts`):
  - hand strokes with the crossfader: `baby` (forward and back, open), `forward` (open on the push
    only), `chirp` (cut before the end of the push, opened late on the pull), `transformer` (four
    cuts), `flare` (a short click in each stroke), `scribble` (eight tiny strokes), `tear` (the pull
    torn in two);
  - platter moves: `backspin` (thrown back hard, dying away), `tapestop`, `rewind`, `spinup`, and
    `play` (normal speed).
- Parameters (`ScratchClipParams.ts`, refused otherwise): `sample=` a sound id — a one-shot plays
  its file, any other library or built-in sound is played into a record when the deck is built,
  `notes=c4+eb4+g4` held 0.6 s in a 1.6 s record (default the section key's root at octave 4) —
  (the track's own `sound=` when left out; a scratch track may have none), `take:<take>` with `stem=`
  (vocals by default), or `asset:<generated sample>`; `from=` the cue point in seconds or `<n>b`
  beats at the section's tempo; `depth=0..1` the stroke length (0.05–0.4 s of record); `speed=0.25..4`
  the hand (quicker, higher strokes above 1 and the rest of the step still; slower, shorter ones below);
  `gain=` dB.
- `tapestop` is an `fx` slot ([effect-chains.md](effect-chains.md)): at each song position — bars counted from 1
  through the whole form, beats in quarter notes — the signal slows over `beats` as `(1 − u)^curve`,
  rests at the end and plays on after a 10 ms fade-in.

## Curves

`ScratchGestureCurves` (Domain, pure) turns a gesture into a **speed** curve (1 = normal, negative =
backwards, linear between points) and a **crossfader** curve (0..1, 2 ms edges) over the step. A hand
stroke has a triangular speed profile — from rest to its peak and back — so the needle never jumps;
every stroke gesture returns the needle to its start. A gesture that runs backwards starts ahead of
the cue (`startOffset`) so it never reads before it.

## Compilation

`ScratchTrackResolver` turns a track's gestures into one `vinyl` instrument: its recordings
(`sources`, at most 16: pack WAVs through the sound catalog with their measured level, other
library sounds as `{instrument, pitches, velocity, heldFrames, frames}` renders (`ScratchRecordSource`:
the measured level in the instrument's gain, plugin sounds refused),
`@project/samples/gen-*.wav`, or a take stem prepared from the cue on like an audio clip played as
it is, `warp=off`, `@takes/…`), a **cue** per gesture (the needle put on a source at a position),
and the speed and fader points on the timeline; the clip's gain and the sound's level ride on the
fader (up to +12 dB). A recording that cannot play is reported once and its gestures are left out; a
take stem being prepared leaves them silent until it is (the session prepares it like an audio
clip). `FxChainCompiler` turns a `tapestop` slot into `{stops: [{atFrame, lengthFrames}], curve}`
(`SongBarTimeline` maps bar.beat to ticks through the performed markers); positions past the end or
inside the stop before are reported and left out.

## Engine

- `crates/dsp/src/vinyl.rs`: the deck computes the needle's position analytically for every
  timeline frame from the speed curve (piecewise linear speed, so the position is quadratic per
  segment and resets at each cue), so any block split and any seek give the same stream; it reads
  with `dsp::varispeed::VarispeedSource`. At speed `s` the record may hold nothing above `1/s` of
  its band: up to normal speed Catmull-Rom reads it as it is; faster, the band-limited copy at
  `2^⌊log2 s⌋` (½, ¼, ⅛ or 1/16 of the rate, Blackman-windowed half-band decimation built when the
  instrument is) is read through a windowed sinc (12 zero crossings, a table built once) whose
  cutoff is the remaining `1/s'`, so the band follows the speed everywhere, also across a copy's
  boundary (tested: what would fold out is gone and what fits keeps its level from 1.5× to 16×). Like a cartridge the deck
  answers the speed: below normal speed the level falls with it, so a stop fades out and a resting
  needle is silent. Recordings come from memory (`PackFileLibrary`) or the content root
  (`InstrumentFactory::sample`); the desktop app's factory adds the take store (`@takes/`). A
  rendered source is played on an instrument the factory builds when the deck is built (never a
  plugin, a deck, a stem or a clip; at most 8 notes and 8 s) and kept in a small cache, so an edit
  that rebuilds the deck does not render again. A deck without any recording (its sources could not
  play) is silent, never a failed song.
- Plan bounds: the generic `params` budget (1024 entries) does not fit a deck's curves, so the plan
  validator reads a `vinyl` instrument as the typed `VinylParams` with its own bounds (16 sources,
  32 768 points per curve, ranges and order) and the generic bounds on each rendered source's
  instrument; the compiler leaves out gestures past the point bound with a warning. A plan the
  engine still refuses is logged (Error log) and announced by the song view, never left unhandled.
- `crates/dsp/src/fx/tapestop.rs`: the track is written into a ring (sized at build for the longest
  stop) and read behind the timeline at the slowing speed with the same Catmull-Rom; the level
  follows the speed. The position follows `seek`/`enter`/`wrap`; a stop that starts where another
  ends takes over at once (the earlier one's resume fade never masks it).
- Both are pure Rust with `libm` maths: the parity fixture's `sc` track (a deck through a tape stop)
  renders bit-identically natively and in the wasm worklet.

## Agent and UI

- `write_tracks`/`edit_track` take the `scratch` kind; `set_effects` takes `tapestop` with `at`
  (song positions). `find_sounds` with a scratching request adds `scratchSources`: the project's
  audio takes (declared or to declare), its generated samples and matching one-shots.
- A scratch track is a track whose clips are all scratch clips (`ScratchTrackRules`): another clip
  on it, or a scratch clip on a layer, is refused and left out. The deck has no sound of its own,
  so the sound's default chain does not play; the track's own `chain=`, `amp=` and `cab=` do, after
  the deck. Its `sound.*` macros reach only what that chain and gear bind
  (`ScratchTrackRules.soundTargets`, the chain bindings mirrored in `INSTRUMENT_CHAIN_MACROS`), the
  rest and every `drum.*` macro are reported inactive; mix and send macros work. The Sound drawer
  lists its records and shows the chain and amp/cab rows without a sound default
  (`TrackChainModel`); the Clip drawer edits a scratch clip as text (its gestures are not notes). MIDI export leaves scratch tracks out like audio tracks.
- A project keeps, saves and recovers a generated sample a scratch clip plays like one a recipe
  plays (`ProjectReferenceAssets`, `GeneratedSampleRetention`), and its content lock pins the pack
  of every scratch clip's `sample=` (`DependencyLockReconciler`), keeping a missing one's lock.
- Eval: the `effects` group ends with `effects-scratches` (scratches on a chorus stab) and
  `effects-tapestop` (a tape stop on the master at the end).
