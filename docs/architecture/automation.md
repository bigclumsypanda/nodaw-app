# Automation and sound-shaping effects

## At a glance

- Automation and sound shaping: score `auto <track>.<target> <section>[#n] a -> b | v@bar[.beat] …` lines (`ScoreAutomationParser`, `setAutomation`/`removeAutomation`) move `level`, `pan`, `space`, `room`, `filter`, `lowcut`, `gate`, `crush` and `stutter` over a section:
  - `AutomationLaneBuilder` compiles them after the automatic mix into plan lanes (`gainDb`, `pan`, `{insert:{slot,param}}`, `{sendDb:{slot}}`), the engine evaluates fader/pan per sample and insert/send lanes on a 32-frame grid of absolute frames (`Effect::automate`, `AUTOMATION_CONTROL_FRAMES`, bit-identical for any block size), a seek plays the interpolated value and a seek before a lane puts the plan value back (`Effect::automation_reset`).
- Buses and the master take lines too (`auto bus:drums.level`, `auto master.filter`, their chain's `fx.<slot>.<param>`; plan lanes with `scope: bus|master`, one owner index space in the engine `LaneOwners`, `MixLaneTargets` at the slots `MixFxChains` reports), and `auto <track>.<macro>` follows a macro by name through its range (`MacroLaneTargets`, `MacroValueMath` in Domain; bindings `mix.level`, `mix.pan`, `send.space`, a synth's `sound.cutoff`, effect parameters):
  - Live updates send the whole lane list (the coalescer keeps the latest `SetAutomation`).
- The `automate` tool writes lanes; the song board draws lane rows under a track (`SongAutomationRow`: drag points, double-click adds, right-click removes; track menu → Automate) and the buses' and master's rows under the tracks; the Mix drawer marks every slider a lane drives (`MixAutomatedMark`).
- New effect kinds `filter` (state-variable LP/HP/BP), `gate`, `bitcrush` and timeline-locked `stutter` (gate or beat repeat, beats counted through the plan's tempo map via `Effect::set_tempo_map`) are reached by `mix filter|lowcut|gate|crush|stutter=0..1` (`stutter.rate`, `stutter.mode`; `SoundShapingConfig.ts`, Mix drawer Character section with step and kind selects):
  - `guitar-high-gain` is a gate → LeadAmp → cab chain
  - `reverse` is a playing technique for any sfizz instrument (a further layer loaded with `direction=reverse`; the note's sample ends where the written note ends, `Articulation::Reversed { layer, alignFrames }`, sfizz patch #15) and an audio clip option (`reverse=on`, the prepared take clip reversed natively).
- Up to 24 inserts per track.

## Automation lanes

A song moves values over time with `auto` lines:

```
auto pad.filter chorus 0.8 -> 0            # ramp over every chorus
auto lead.pan verse#2 -0.6@1 0.6@5 0@8.3   # points at bar[.beat], one occurrence
auto keys.level intro -24@1 0@end shape=exp
auto master.filter outro 0 -> 0.8           # the whole mix darkens
auto bus:drums.level break -12 -> 0         # a bus's fader
auto lead.grit verse 0 -> 1                 # a macro of the track, 0..1
```

- **Targets** (`src/Domain/Music/Score/Config/AutomationTargets.ts`): `level` (dB on top of
  the track's trimmed fader), `pan` (-1..1), `space` and `room` (the sends, 0..1 like
  `mix space=`), and the sound-shaping controls `filter`, `lowcut`, `gate`, `crush`,
  `stutter` (0..1 like their `mix` values), and an effect of the track's own chain,
  `fx.<slot>.<param>` ([effect-chains.md](effect-chains.md)).
- **Buses and the master**: a line's owner may be `bus:music|drums|fx|room` or
  `master`; they take `level` (dB on top of the bus's or master's plan level), `filter` and
  `lowcut` (an open low-pass or high-pass is put after the owner's own chain for the lane to
  move) and their `fx` chain's effects as `fx.<slot>.<param>`. The master's chain plays
  before the automatic master's loudness gain, so the lane filter sits there too.
- **Macros**: `auto <track>.<macro>` follows one of the track's macros by name.
  Its 0..1 points move the macro the way its slider does — through the macro's range and
  curve (`MacroValueMath`) — onto what it is bound to: `mix.level` (from where the macro's
  own value put the fader), `mix.pan`, `send.space`, an effect parameter, or `sound.cutoff`
  of a synth voice (the engine's `filterCutoffHz` lane, in Hz as the preset maps the macro).
  A macro bound to anything else is refused with the reason; removing a macro removes its
  lanes.
- **Positions** are 1-based bars and beats inside the section occurrence; `a -> b` runs from
  the first beat to the section's end, `@end` is the section's last moment. A line without
  `#n` applies to every occurrence; an occurrence line replaces it there.
- **Holding:** before a lane's first point the static mix value plays; after its last point
  the value holds until the next line starts (no ramp across the sections between). A seek
  before a lane, or removing it, puts the effect or send back to its plan value.
- **Variants:** a line without `#n` plays in every occurrence of its section, variants
  included; `#n` is the n-th occurrence without a variant. Inserting or removing a form entry
  renumbers occurrence lines (or drops them with their occurrence); reordering a section
  that has occurrence lines is refused, as for occurrence clips.
- **Shapes:** `shape=exp` accelerates toward the target. Frequency lanes use the engine's
  exponential curve; other targets (dB, pan, sends, amounts) are drawn as short linear steps
  along an accelerating curve. Points sit on whole beats.
- **Score model:** `ScoreAutomationParser` (parse and canonical print), commands
  `setAutomation`/`removeAutomation` (`ScoreAutomationCommandEditor`, one Undo step per
  batch; a removed track or renamed section takes its lines along).

### Compilation

`AutomationLaneBuilder` runs after the automatic mix and master, so lanes find their final
insert slots and the level lane adds to the trimmed fader. It joins every occurrence's line
into one plan lane per track and target (`RenderPlan.automation`):

| Score target               | Plan target                                                            | Value                            |
| -------------------------- | ---------------------------------------------------------------------- | -------------------------------- |
| `level`                    | `gainDb`                                                               | fader + value                    |
| `pan`                      | `pan`                                                                  | value                            |
| `space`, `room`            | `{ sendDb: { slot } }`                                                 | `sendGainDbFromSpace(value)`     |
| `filter`                   | `{ insert: { slot, param: cutoffHz } }` on the low-pass channel filter | 20 kHz → 150 Hz, exponential     |
| `lowcut`                   | same on the high-pass channel filter                                   | 20 Hz → 2 kHz, exponential       |
| `gate`, `crush`, `stutter` | `{ insert: { slot, param: amount } }`                                  | value                            |
| `fx.<slot>.<param>`        | `{ insert: { slot, param } }` on that chain effect                     | value (`band<n>.hz` exponential) |
| `fx.<alias>.param:<id>`    | `{ insert: { slot, param: { pluginParam: { id } } } }`                 | the plugin's own value           |
| bus/master `level`         | `gainDb` with `scope: bus` (the plan bus id) or `scope: master`        | plan level + value               |
| bus/master `filter`, …     | `{ insert: { slot, param } }` on the bus's or master's inserts         | as for tracks                    |
| `<macro>`                  | the target the macro is bound to                                       | through the macro's range        |

Resolution lives in `TrackLaneTargets` (tracks), `MixLaneTargets` (buses and the master, at the
slots `MixFxChains` reports) and `MacroLaneTargets`; `AutomationLaneBuilder` joins the lines.

A lane puts its effect in at the neutral value when the `mix` line does not (`SoundShapingResolver`),
and a `space`/`room` lane adds the send it moves (silent at first).

### Engine

`crates/dsp/src/engine/graph/automation.rs` evaluates lanes per frame: fader and pan apply per
sample; insert and send lanes keep their per-frame values and the mix reads them on a
32-frame grid of absolute frames (`mix.rs`, `AUTOMATION_CONTROL_FRAMES`: the insert renders
in segments that start on the grid, `Effect::automate` before each; a send ramps to the next
value), so renders stay bit-identical for any block size (`exact_parity`). The fixture plan
automates the new effects and a send, so the parity and allocation gates cover them. A seek places each lane's cursor on the point before the
position, so a seek into a ramp plays the interpolated value at once. The fader lane carries
any dB value (the sentinel is NaN). Insert slots and send slots are validated against the
track (`plan/validate.rs`); up to 24 inserts per track. Lanes of a bus or the master
(`AutomationLane.scope`) share one owner index space with the tracks (`LaneOwners`: tracks,
then buses, then the master): their values are kept per frame, the bus mix and the master
stage read the fader per sample and their inserts on the same control grid, and a seek puts
their inserts back to the plan value. They reach only the fader and inserts. Live updates send
the whole lane list (`SetAutomation` replaces every lane; the update coalescer keeps the latest
list).

### Agent and UI

- The `automate` tool (shared by chat and MCP) writes ramps or points and removes lanes;
  `get_song` lists the lines; the prompt explains when to use it.
- The song board draws one lane row per automated target under its track
  (`SongAutomationRow`, `SongAutomationLanes`): drag a point (snapped to beats, one Undo
  step), double-click to add a point or a line in an empty section, right-click a point to
  remove it, the header's × removes the lane. A track's menu → **Automate** adds a lane.
- The board shows the buses' and the master's lanes under the tracks (owner and target on the
  row) and a macro lane by its name.
- The Mix drawer's Advanced popover lists the track's lines, and every slider a lane drives
  (fader, pan, space, room and the Character sliders) carries an **Auto** mark whose tooltip
  names the sections: after the lane's first point the lane sets the value, not the slider.

## Sound-shaping effects

Built-in, allocation-free effect kinds (`crates/dsp/src/fx`), reached by `mix` values (0..1)
and the Mix drawer's Character section:

| `mix` value | Effect kind          | What it does                                                                                                                         |
| ----------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `filter`    | `filter` (low-pass)  | state-variable filter with a slight resonance; cutoff glides per sample                                                              |
| `lowcut`    | `filter` (high-pass) | thins the track from below                                                                                                           |
| `gate`      | `gate`               | noise gate with hysteresis and hold; optional sidechain key                                                                          |
| `crush`     | `bitcrush`           | 6-bit, 8× sample-and-hold at full amount                                                                                             |
| `stutter`   | `stutter`            | tempo gate (`stutter.mode=gate`) or one-beat beat repeat (`repeat`), step `stutter.rate=1/4…1/32` (the Character section picks both) |

Chain order on a track: gate → role chain (HPF, EQ, compressor) → tone → punch → drive →
crush → width → echo → texture → stutter → lowcut → filter → duck. The stutter counts beats
through the plan's tempo map (`Effect::set_tempo_map`: segments built off the audio
thread at each section's tempo change) from the timeline frame (`seek`/`enter`/`wrap`), so it
stays on the beat after a seek, a loop wrap or a tempo change. A chain reverb's `mix` is
automatable too (`fx.<slot>.mix`, glided over 5 ms).

`guitar-high-gain` (`InstrumentChainsConfig.ts`) is a gate → compressor → high-gain LeadAmp →
Cabs2 chain for heavy rhythm guitars, loudness-neutral like the other chains
(`crates/dsp/tests/instrument_chains.rs`).

## Reverse

`reverse` is a playing technique for any sfizz instrument (packs and the user's libraries):
`notes "C4:1/2:reverse"`, a clip's or track's `articulation=reverse`. The compiler adds a
further sfizz layer of the instrument's own SFZ with `reverse: true`
(`SampledArticulationResolver`); the engine loads it with `direction=reverse` on every region
(`SfizzInstrument::load_reversed`; flat SFZ only, as packs and user libraries are; release
triggers are left out). A reversed note ends its sample where the written note ends (the plan articulation `{ reversed: { layer, alignFrames } }`, the note's length as the score
wrote it — triplets and free lengths too; phrasing's stretch of a phrase's last note keeps it in
`writtenDurationTicks` — bounded like a plan (at most an hour); sfizz patch #15 starts
further into a longer reversed sample or waits with a shorter one), so the swell peaks on the beat
the note leads into. A seek, loop wrap or graph swap into a reversed note keeps that end: the
chase counts the alignment from where it starts and leaves a swell that already ended silent. Cost: the reversed layer loads the instrument a second time and sfizz
reads reversed samples whole (no streaming, loops ignored), so a large compressed pack takes
longer to load and more memory. Without native sfizz (`dev:web`) the notes play forwards.
Instruments that are not sampled play forwards with a warning.

An audio clip of a take plays backwards with `reverse=on` (the Clip drawer's
**Reverse** switch): the take clip is prepared as usual — warped onto the song's beats and
transposed — then reversed (`takes.prepare_clip`, `reverse` in the request, so the reversed
clip has its own cache file; a forward clip keeps the key it had before).
