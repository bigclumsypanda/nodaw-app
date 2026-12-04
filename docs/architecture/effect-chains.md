# Effect chains

## At a glance

- Track effect chains: `fx <track> = eq 250:-3 10k:+2:highshelf hp=90 | comp thr=-18 ratio=4 sc=kick | delay 1/8. pingpong mix=0.2 | reverb plate-dark | aw totape9 | plugin <alias>/<sound>` (`FxKinds.ts`, `ScoreFxParser`/`FxSlotParser`, commands `setEffects`/`removeEffects`) compiles (`FxChainCompiler`) after the instrument chain and before the role chain:
  - The automatic mix measures after it, and a chain's own compressor (role compressor at ratio 1), low cut or shelves switch `autocomp`/`autohpf`/`autotilt` off for that track
  - `peq` has `lowCut`/`highCut`
  - The agent writes chains with `set_effects` (presets in `FxChainPresetsConfig.ts`, each with the parts it suits; `write_tracks` returns them for the new parts it writes without a chain, `EffectChainSuggestions`, and `listen`'s masking findings name the eq cut — effects are part of every part's sound, not only a reply to a request)
  - A track's effects are listed under its fader on the board (`SongTrackEffects`: one line each with on/off; the row grows per effect) and a line opens the drawer's **Effects** tab on that effect (`EffectsDrawer`: every chain listed — tracks drawn as their instruments, the master and the buses, each with its count — beside the chosen chain's `MixEffectsPanel`: EQ curve with draggable points, compressor with live gain reduction from telemetry `gainReduction`, sliders, plugin windows on `track:<id>/insert:fx<n>`; every choice in view, no selects: the echo time and Airwindows algorithm as chips, reverb spaces as cards, an EQ band's shape as its curve, `EqShapeGlyphs.ts`), read left to right as the work goes, one card per step: the chains, **Add effect** (`MixEffectLibrary`: a switch with counts between the effects as compact tiles with an icon and one line each, `MixEffectIconsConfig.ts`, the ready-made chains, the track's own first, and every plugin effect, the plugins as a column with their counts beside one search, `MixPluginEffectList`), the chain itself, the picked effect's settings — a plugin's parameters grouped by its own groups or the prefix of their names, its main controls first, each named above its slider with the plugin's text for the value, on/off ones as switches, `PluginParamGroups`, `PluginParamControl`, as in the Sound tab), editable while the song plays
  - On/off is on both the line and the tab and writes the same score.
- No popup and no panel under the track: the board's lines and the Mix drawer's FX and bus buttons only show a chain (`SongEffectsFocus.show`, which the drawer follows to the Effects tab, opening itself when collapsed).
- Bus and master chains, effect automation and macros, the live spectrum and plugin effects: `fx bus:drums|music|fx|room = …` plays after the bus's own stage and `fx master = …` before the automatic master's loudness gain, clip and limiter (`MixFxChains`, `MasterChain.beforeLoudness`; no `sc=` there; Mix drawer master strip → `MixBusEffects`):
  - Plugin effects play on buses and the master too (nodes `bus:<plan id>/insert:fx<n>`, `master/insert:fx<n>` through `PluginNodes`, shared by compiler, editors, live capture and telemetry; every plugin any song plays — fx slots of tracks, buses and the master, layers — keeps its project lock (`ScorePluginUse`, `ProjectPluginLocks`); a bus or master button marks a plugin that is missing here and its panel says the chain plays without it (`PluginSlotAvailability`); a track whose bus and sends reach the master with different latency delays the earlier paths, `EngineTrack.feed_delays`)
  - `auto lead.fx.<slot>.<param>` and `macro lead.grit = fx.<slot>.<param>` move a chain effect by slot name or kind (`FxParamTarget`, `FX_AUTOMATABLE`: comp thr/ratio/mix, sat drive/mix, delay fb/mix, chorus depth/mix, tremolo depth, eq band<n>.gain/hz; engine `AutomationParam` `thresholdDb`/`ratio`/`driveDb`/`feedback`/`depth`/`bandGainDb`/`bandHz`, effects keep a plan copy for `automation_reset`)
  - The EQ editor draws the tapped insert's spectrum before and after while playing (`PlaybackSpectrumTap` → `playback.set_spectrum_tap`, engine `SpectrumTap`, `playback/spectrum.rs` 64 log bands in telemetry `spectrum`)
  - The effect panel adds plugin effect presets as `plugin` slots (`PluginTrackAssigner.addEffect`) and slots reorder by drag.
- Plugin effects under the agent's control: `find_sounds details` with `effect: {track, slot}` lists a plugin's controls, main ones first (`PluginControls`: CLAP remote-controls pages, else proposed; no hidden, read-only or bypass), `set_effects` plugin items take `preset` (an effect preset or `plugin-library/<id>`) and `params` by id, name or group/name as numbers or the plugin's own words (helper protocol 6 `ParamFromText`/`ParamToText`, captures take `texts` and report values not yet read back in the plugin's words; `PluginParamTuning`, `PluginEffectSlots`, results `pluginEffects` with what the plugin read back):
  - A sound another place of any song plays (another slot of the chain too) is copied before new values, by the agent and the slot panel alike (`PluginSoundSharing`)
  - `fx.<alias>.param:<id>` targets macros (`PluginTrackResolver.fxSlot`) and lanes (`AutomationParam::PluginParam`, timed events in the block through `Effect::automates_by_events`/`automate_at`, at most 32 per plugin insert: `MAX_PLUGIN_PARAM_LANES`, `PluginLaneLimit`), values in the plugin's plain range (`PluginParamRangeGuard`)
  - The effect panel's plugin slot shows its parameters (`MixPluginSlot`), the Automate menu its main controls (`PluginEffectTargets`), a new lane starts where the slot plays (`PluginLaneStart`) and the board line shows two main controls in the plugin's words (`PluginSoundSummaries`).
- What plugins do, measured ([plugin-host.md](plugin-host.md) last section): effect presets are measured in the background like instrument presets (`plugins.describe_effect`, `plugin_host/effect_measure.rs`: a loud and a soft second of the built-in kit and synth chord plus a held sine, dry against wet → level, brightness, compression, crest, width, harmonics, tail; stored as `effect`, SQLite `effect_json`), their words (`PluginEffectWords.ts`: darker, compressed, saturated, wider, spacious…) rank effect presets in `find_sounds` and show as `character`:
  - Presets of bridged (yabridge) plugins are measured once `find_sounds` showed them
  - `set_sound` `params` set an instrument plugin's parameters by id or name, as numbers or in its words (`PluginSoundTuner`, a copy when shared, the track's macros start at the new value)
  - Main controls without remote-controls pages add effect controls by name (`PLUGIN_CONTROL_SYNONYMS`: threshold, ratio, mix…).

A track or layer, a bus or the master can carry its own insert effects, in order, written as one
`fx` line:

```
fx lead = eq 250:-3:q1.2 3k:+1.5 10k:+2:highshelf hp=90 | comp@glue thr=-18 ratio=4 att=10 rel=120 makeup=2 | delay 1/8. pingpong fb=0.3 mix=0.18
fx drums/intense = comp off thr=-12 ratio=2 mix=0.6 sc=bass | transient attack=0.3
fx bus:drums = comp@glue thr=-16 ratio=2 att=30 | sat drive=3 mix=0.4
fx master = aw totape9 mix=0.5
```

## Score language

- One line per track or layer; slots are separated by `|`, at most 12. A slot is
  `<kind>[@<name>] [off] [<word>] <bands…> <flags…> <param>=<value>…` (`FxKinds.ts`,
  `ScoreFxParser`, `FxSlotParser`). `off` bypasses a slot (it stays in the line, silent).
  A track named `fx` still writes clip lines: only `fx <target> = …` is a chain.
- Kinds and parameters (ranges as the engine checks them):

| Kind        | Positional word                                                          | Parameters                                                    | Engine kind   |
| ----------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- | ------------- |
| `eq`        | bands `<hz>:<gain>[:q<q>][:<shape>]`                                     | `hp=`, `lp=` (Hz)                                             | `peq`         |
| `comp`      | —                                                                        | `thr` `ratio` `att` `rel` `knee` `makeup` `mix`, `sc=<track>` | `compressor`  |
| `sat`       | —                                                                        | `drive` (dB) `tone` `mix`                                     | `saturation`  |
| `transient` | —                                                                        | `attack` `sustain` `out`                                      | `transient`   |
| `chorus`    | —                                                                        | `voices` `rate` `depth` `spread` `mix`                        | `chorus`      |
| `tremolo`   | —                                                                        | `rate` `depth` `spread`                                       | `tremolo`     |
| `delay`     | note `1/2 1/4 1/4. 1/4t 1/8 1/8. 1/8t 1/16 1/16. 1/16t`, flag `pingpong` | `ms` (instead of a note) `fb` `mix` `damp`                    | `delay`       |
| `reverb`    | a space (`ReverbSpacesConfig.ts`)                                        | `room` `mix` `pre` (ms) `lowcut` `highcut`                    | `reverb`      |
| `limit`     | —                                                                        | `ceiling` `rel`                                               | `limiter`     |
| `width`     | —                                                                        | `width` (0..2) `mono` (Hz, 0 = off)                           | `stereoImage` |
| `aw`        | an Airwindows algorithm (`totape9`, `channel9`, …)                       | the algorithm's own controls (0..1), `mix`                    | `airwindows`  |
| `plugin`    | a project plugin sound `<alias>/<sound>`                                 | —                                                             | `clapFx`      |
| `tapestop`  | song positions `@<bar>[.<beat>]`, several with commas (`@8.3,16`)        | `beats` (0.25..16, length) `curve` (0.25..4)                  | `tapestop`    |

- EQ band shapes: `bell` (default), `lowshelf`, `highshelf`, `lowcut`, `highcut` (12 dB/octave,
  gain ignored; the engine's `PeqShape::LowCut`/`HighCut`). At most 8 bands with `hp`/`lp`.
- Printing is canonical (`ScoreFxParser.print`): bands and flags after the word, parameters in the
  kind's table order, frequencies from 1 kHz as `3k`. Commands (`setEffects`/`removeEffects`,
  `ScoreFxCommandEditor`) validate by printing and re-reading, one Undo step per batch. Removing a
  track removes its chain and drops `sc=` keys that named it.

## Compilation

`FxChainCompiler` turns the slots into inserts; `TrackPlanBuilder` places them after the
instrument's own chain (amp/cab) and before the role chain, so a track plays
**instrument → instrument chain → its `fx` chain → role chain (automatic mix) → fader → sends**.

- The automatic mix measures stems after the chain (`instrumentInserts` covers it; a stem plays
  alone, so a chain compressor keyed from another track listens to the stem itself there) and
  tunes the role chain as before. A chain's own compressor switches `autocomp` off for that track
  and runs the role compressor at ratio 1 (the shape stays); an `hp=` or `lowcut` band
  switches `autohpf` off and opens the role high-pass to 20 Hz; shelves switch `autotilt` off.
- `sc=` keys a compressor from another track (never itself). A key that would close a loop with
  other sidechains (the automatic ducking keys bass and pad from the drums) is dropped from the
  chain's compressor with a warning, so the song still plays (`SidechainCycles`).
- A delay note follows the song's first tempo; one longer than the engine's two seconds (a half
  note below 60 bpm) plays two seconds, with a warning.
- A plugin slot is a `clapFx` insert on node `track:<id>/insert:fx<n>`; its window opens from the
  editor and live edits are captured into the slot's plugin sound (`PluginEditorSessions`).
- A reverb space that does not exist is left out with an `fx` warning; a bypassed slot plays nothing.
- A parameter change keeps the graph's shape, so playback applies it in place
  (`setInsertParams`); adding, removing, bypassing or reordering slots swaps the plan.

## Agent

`set_effects` (chat and MCP) writes chains from structured effects or a preset (an effect of a
kind the preset has replaces that slot, so a written delay tunes the preset's delay)
(`FxChainPresetsConfig.ts`, each with the parts it suits: vocal-bright, vocal-take, vocal-warm,
vocal-rock, punchy-drums, drum-glue, warm-keys, epiano, lofi-tape, wide-pad, strings-hall,
lead-synth, pluck-echo, bass-glue, guitar-double, guitar-space, dub-echo), `mode: append` adds to
the existing chain and `remove: true` deletes it; what does not validate comes back under
`notApplied`. `get_song` lists the chains (`effects`), `read_track` shows the track's one.

Effects are part of every part's sound, not a reply to a request: the instructions and the tool
description say so, `write_tracks` returns `effects` for the new tracks it writes without a chain
(the presets made for each part — a take's voice, a guitar sound, else the role — and `drum-glue`
for `bus:drums` with new drums; `EffectChainSuggestions`), and `listen`'s masking findings name the
eq cut that carves room (`set_effects pad eq 400:-3`).

## On the board and in the Mix drawer

A track's effects are always listed under its fader on the board (`SongTrackEffects`), one
line per effect with its name, main values (`FxSlotSummary`) and an on/off switch; the row
grows by one line per effect (`SongBoardRowHeight`), and an empty chain shows **Add effect**.
A click on a line opens the drawer's **Effects** tab on that effect (`EffectsDrawer`): every
chain of the song on the left — the tracks drawn as their instruments, then the master and the
buses, each with how many effects it holds — and the chosen chain's panel (`MixEffectsPanel`)
beside it. The tab reads left to right as the work goes, one card per step: the chains, **Add
effect** (`MixEffectLibrary`: a switch with counts between the effects as compact tiles with
an icon and one line on what each does, the ready-made chains — the ones made for the track's
role first — and the installed plugins' effects grouped by plugin with a search), the chain
itself and the picked effect's settings. An effect's own choices are chips and cards too: the
delay's echo time, the reverb's spaces with how each sounds, the Airwindows algorithm and an
EQ band's shape drawn as its curve. The on/off switch is on both the line and the panel; both write the same score, so
they always agree. There is no popup and no panel under the track: the board's lines and the
Mix drawer's **FX** buttons on strips, buses and the master only show a chain
(`SongEffectsFocus.show`), and the drawer follows every show to its Effects tab, opening itself
when collapsed.

The panel holds the chain in order with on/off, drag, move and remove (Undo, no confirmation),
**Add effect** by group, **Presets** and **Plugin**, and the picked effect's editor — the EQ curve
(`MixEqEditor`: drag a point, wheel for Q, double-click to add, right-click to change its shape;
`EqResponse` draws the engine's biquads), the compressor with its transfer curve and live
gain-reduction meter (`MixCompressorEditor`; compressors of a chain are `metered`, the engine
reports each track's peak reduction of its metered compressors per callback,
`Engine::take_gain_reduction` → telemetry `gainReduction`, reset only by the telemetry feed), and
sliders for the other kinds. Effects stay editable while the song plays; only an assistant turn
holds them.

## Bus and master chains

`fx bus:<drums|music|fx|room> = …` and `fx master = …` (`FxChainTarget`, `FX_CHAIN_BUSES`) take
the same slots except `sc=` (no sidechain key there; the parser refuses it). Plugin effects
play there too: each slot is its own helper instance on node
`bus:<plan bus id>/insert:fx<n>` or `master/insert:fx<n>` (`PluginNodes`, shared by the
compiler, the editors, live capture and telemetry), resolved like a track's
(`PluginTrackResolver.fxSlot`), dry with a warning when the plugin or its sound is missing;
plugins used only in `fx` slots keep their project lock. A latent plugin on a bus delays that
bus alike for every track; a track whose bus and sends reach the master with different latency
delays the earlier paths (`EngineTrack.feed_delays`), so a send's reverb stays with its dry
signal. `MixFxChains` compiles them: a bus chain plays after the bus's
own stage (the drum glue, the reverb returns; plan buses `music`, `drums`, `fx`, `fx-room`), the
master chain after the automatic master's tonal EQ, glue and stereo image and before its
loudness gain, soft clip and limiter (`MasterChain.beforeLoudness`), so the master still lands
on its loudness target. The room bus plays only while some track sends to it; its chain without
a send is reported. The Mix drawer's master strip has a button per chain (`MixBusEffects`: a
plugin mark, a red dot while one of its plugins has crashed or is not installed or switched off
here, `PluginSlotAvailability`; the slot's panel then says the chain plays without it and how to
bring it back) that opens its panel in the drawer
(no meter); the status bar's CPU meter names the buses' and the master's plugin load.

## Automation and macros of effect parameters

`auto <track>.fx.<slot>.<param> …` moves an effect of the track's own chain, and
`macro <track>.<name> = fx.<slot>.<param> range=a..b` gives it a control. `<slot>` is the slot's
name (`comp@glue` → `glue`) or its kind when the chain holds one of that kind
(`FxParamTarget`). The parameters (`FX_AUTOMATABLE`, values in the effect's own units):

| Kind      | Parameters                                                             | Engine (`AutomationParam`)    |
| --------- | ---------------------------------------------------------------------- | ----------------------------- |
| `comp`    | `thr` (dB), `ratio`, `mix`                                             | `thresholdDb`, `ratio`, `mix` |
| `sat`     | `drive` (dB), `mix`                                                    | `driveDb`, `mix`              |
| `delay`   | `fb`, `mix`                                                            | `feedback`, `mix`             |
| `chorus`  | `depth` (ms), `mix`                                                    | `depth`, `mix`                |
| `tremolo` | `depth`                                                                | `depth`                       |
| `eq`      | `band<n>.gain` (dB), `band<n>.hz` (exponential), the score's n-th band | `bandGainDb`/`bandHz {band}`  |

`AutomationLaneBuilder` resolves the slot to its plan insert (`FxChainCompilation.slots`; with
`hp=` the plan's first band is the cut and the score's bands follow it). The engine effects keep
a copy of their plan values: `automate` moves the live value on the 32-frame grid like the
other insert lanes, `automation_reset` puts the plan value back, nothing allocates, and the
render is the same for any block size (`crates/dsp/tests/effect_automation.rs`). A macro value
is the effect's actual value, clamped to its range and the parameter's (`FxMacroValues`). An
edit that removes or renames the effect drops its lanes and marks its macros inactive
(`ScoreFxCommandEditor.following`, `MacroReporter`). The song board's track menu → **Automate**
lists the chain's parameters, a new lane starts at the effect's value. Bus and master chains
take lanes too (`auto bus:drums.fx.glue.thr …`, `auto master.fx.sat.drive …`;
[automation.md](automation.md)), and a chain reverb's `mix` is automatable.

## Live spectrum in the EQ editor

While the song plays, the EQ editor of a track's chain draws the signal before the EQ (soft
area) and after it (line) under the curve. `PlaybackSpectrumTap` follows the edited slot to its
plan insert (`RenderPlanCompilation.effectInserts`, after render-ahead dropped a stem's
instrument chain) and sends `playback.set_spectrum_tap`; the engine's `SpectrumTap` (fixed
rings, allocated with the graph) records that insert's mono input and output, the callback
copies the latest 2048 frames into telemetry atomics, and the telemetry task turns them into 64
log bands from 20 Hz to 20 kHz (`playback/spectrum.rs`: Hann window, the engine's own FFT, dB
against a full-scale sine) in `TelemetrySnapshot.spectrum`. `PlaybackSpectrumView` lets bands
fall slowly between ticks. Buses, the master and `dev:web` show no spectrum.

## Plugin effects and reordering

The effect panel's **Plugin** button lists effect presets of the installed plugins
(`PluginTrackAssigner.searchEffects`) and adds the chosen one as the chain's last slot: the
preset becomes a project plugin sound and a `plugin <alias>/<sound>` slot in one Undo step
(`PluginPresetAssigner.captureEffect` + `effectSlot`: placed on the chain as it is when the
capture ends); the slot's editor (`MixPluginSlot`) has the plugin's window, CPU and crash banner
and its own parameters, main controls first (`MixPluginSlotParameters`). Slots reorder by
dragging their handle (`SongSortableList`) as well as by the move buttons.

## Plugin effects under the agent's control

The plugin standards give the parameters and their texts; the meaning is read from the names
and checked by listening.

- **Controls.** `PluginControls` orders a plugin's settable parameters (no hidden, read-only or
  bypass one): its own main controls first — CLAP `remote-controls` pages in page order, else the
  ones `PluginMacroMapper` proposes — then the rest by group. `find_sounds details` with
  `effect: {track, slot}` (slot name, kind, plugin alias or position) or a sound lists them with
  id, group, value, the plugin's text and range; `query` narrows them, `limit` goes past 40.
- **Setting.** `set_effects` plugin items take `preset` (an effect preset or a sound of the
  user's library, `plugin-library/<id>`, captured into the project) or `sound`, and `params` by id, name or `group/name`: a number in the plugin's range,
  or the plugin's own words (`"-18 dB"`, `"4:1"`, `"On"`) that the plugin reads itself (helper
  `paramFromText`: CLAP `text_to_value`, VST3 `getParamValueByString`; protocol 6). A preset
  and its values are one capture; a project sound any other place of any song plays — another
  slot of the same chain, another chain, a track or a layer — is copied first and only the tuned
  slot plays the copy (`PluginSoundSharing`, `PluginEffectSlots`); the slot panel's parameter
  view does the same in one Undo step (`PluginParameterEditor.setParam` with the slot's place). Unknown, ambiguous or unset names come back under `notApplied`
  with the closest names (`PluginParamTuning`); the result lists what the plugin read back and
  its main controls (`pluginEffects`). The values are the sound's overrides.
- **Macros and automation.** `macro … = fx.<alias>.param:<id>` and `auto <track>.fx.<alias>.param:<id>`
  move a plugin slot's own parameter (values in the plugin's plain range — `add_controls` and
  `automate` refuse others with both ranges, `PluginParamRangeGuard`; `FxParamTarget` reads a
  plugin slot by its alias). The compiler puts macro values into the insert's parameters
  (`PluginTrackResolver.fxSlot`); a lane is `{ insert: { slot, param: { pluginParam: { id } } } }`
  and reaches the plugin as timed parameter events inside the block, never in 32-frame segments
  (`Effect::automates_by_events`/`automate_at`, the proxy's `Automation` queue: only changes,
  the plan's values back after a reset). At most 32 plugin parameter lanes per plugin insert
  (`MAX_PLUGIN_PARAM_LANES`: plan validation refuses more, the compiler leaves the rest out with
  a warning, `PluginLaneLimit`), so the queue holds every grid point of an engine block on every
  lane and never drops a value. The track menu's Automate lists a plugin slot's main parameters
  by the plugin's names (`PluginEffectTargets`); lanes take the plugin's range from its scan and
  a new lane starts where the slot plays now — a bound control, else the plugin's read-back of
  the sound (`PluginLaneStart`).
- **Board line.** A plugin slot's line under the fader shows its first two main controls in the
  plugin's own words once the sound was loaded (`PluginSoundSummaries`: once per sound revision,
  one at a time), the sound's name until then.
