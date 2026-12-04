# Realtime playback

## At a glance

- Realtime playback: the playback callback and the plugin helpers' audio threads get realtime priority (`src-tauri/src/realtime.rs`: `SCHED_FIFO` within the user's limits, else RealtimeKit over `zbus`; helpers report their thread with `Notice::AudioThread`, protocol 5; `NODAW_REALTIME=off` skips it):
  - Telemetry carries the callback load window (`playback/load.rs`: average, p99, peak, allocation-free), per-track cost (`engine/cost.rs`, one track per block) and the scheduling state for the status bar's CPU meter (`CpuMeter`; amber from 30 %, red from 55 %, `CPU_METER_WARNING`/`CPU_METER_CRITICAL`; its card charts the last minute and draws the shares and the heaviest tracks as bars; a click opens Settings on Playback quality, which the `cpuLoad` tip suggests once it reads heavy; the RAM and cache chips have the same small cards — NoDAW's memory over five minutes with its and the whole computer's share, `app.system_memory`, and the open project's share of the prepared tracks, a click opening Settings where they are cleared — `StatusSparkline`, `StatusShareRow`), which shows one counter: the larger of that load and NoDAW's whole share of the processor (`app.cpu_usage`: the app and every plugin helper, exited ones included — Windows' helper job accounting, reaped children on Linux/macOS — so `listen`, exports and preparations count; `CpuMeterReading`)
  - Insert parameter changes travel as `setInsertParams` (`InsertParamsDiffer`; the graph's shape keeps only insert kinds) and apply in place — effects built off the audio thread (`engine/inserts.rs`, same kind/latency/sidechain, never `clapFx`)
  - EQs, compressor, loudness gain, soft clip, stereo image and limiter adopt the new settings keeping their state (`Effect::adopt`), other kinds crossfade 10 ms in the slot (`EngineInsert::replace`, faded effects leave via `Engine::take_faded_effect`), else a swap of the updated plan (`playback.status` counts `structuralSwaps`/`inPlaceInserts`)
  - The automatic mix keeps its chain's shape (always the EQ with `AUTOMIX_EQ_BANDS` bands, flat ones skipped; a compressor at ratio 1 instead of removed), so mix rounds never swap
  - `RenderPlan::apply` keeps a host's plan copy current (wasm)
  - A swap enters the fresh graph without resetting its new inserts (`Effect::enter`), its compressors and limiters starting from the playing ones' gain reduction and lookahead (`Effect::take_state`; from none a track came through up to 11 dB louder) while the safety stage runs on, and a loop wrap keeps every insert's tail (`Engine::wrap`, `Effect::wrap`) and fades the instrument audio it cuts out over 4 ms on top of the new audio (`WrapDeclick`)
  - The playback session puts the live mute/solo overlay into the plan it gives the engine, so a swapped-in graph starts soloed
  - Settings → Audio → Playback quality (High/Balanced/Light: `PlaybackQualityReducer` for the playback plan, `playback.set_quality` → `SamplerMode::LiveLight`; exports always High)
  - Offline work goes through `background::run(Priority, …)` (user work at once, three background slots with at most two per priority so low work never takes the last one, low priority waits while playback is busy and long queues give their slot back between jobs with `yield_slot`; render pool one or two cores short; live graph prepares on `prepare_live`)
  - While a song plays `get_song` names tracks above 15 % of the audio budget (`heavyTracks`).

Playback stays glitch-free under load and on weak machines, and the app knows
how close it is to its time budget.

## Realtime priority

- The playback callback reports its thread id once per stream
  (`Telemetry::report_audio_thread`); a short-lived thread (`nodaw-realtime`,
  `src-tauri/src/playback/device.rs`) promotes it through
  `src-tauri/src/realtime.rs`: `sched_setscheduler(SCHED_FIFO | SCHED_RESET_ON_FORK, 10)`
  when the user's limits allow it (`RLIMIT_RTPRIO`, the `audio` group), else
  RealtimeKit on the system bus (`MakeThreadRealtimeWithPID` after capping
  `RLIMIT_RTTIME` at `RTTimeUSecMax`, as PipeWire does) over the `zbus` the app
  already links. NoDAW never changes system limits; without either path it
  logs once and plays at normal priority.
- RealtimeKit needs a cap on realtime CPU time without blocking
  (`RLIMIT_RTTIME`): the hard cap is RealtimeKit's maximum, the soft cap three
  quarters of it, and a `SIGXCPU` handler drops an overloaded callback (a song
  above 100 % load) back to normal scheduling before the hard cap could kill
  the app; the tooltip then reads "normal priority".
- Plugin helpers report their audio thread (`Notice::AudioThread`, protocol 5) and the parent promotes it with the helper's pid — directly only (a
  helper has no `SIGXCPU` guard, so no RealtimeKit for it). Promotion checks
  that the thread belongs to the process (`/proc/<pid>/task/<tid>`).
- The CPU meter's tooltip says how the thread runs (`direct`, `rtkit`, `off`).
  `NODAW_REALTIME=off` skips the promotion for measurements.
- Granting it: RealtimeKit (`rtkit-daemon`, installed with PipeWire on most
  desktops) needs nothing; otherwise add the user to the `audio` group with an
  `rtprio` limit (`/etc/security/limits.d/audio.conf`: `@audio - rtprio 95`).

**Measured** (16 cores, PipeWire, Dub&Alternatine song 5 at buffer 256, every
core busy with `yes` for 20 s): with RealtimeKit 0 xruns, callback load 16 %
average, peak 22 %; without realtime priority 0 xruns, 19 % average, peak
79 %. The peak is the preemption a smaller machine turns into dropouts.

## CPU telemetry

- `LoadMeter` (`src-tauri/src/playback/load.rs`): the callback bumps one of
  100 atomic buckets (2 % of its budget each), a running peak and sum; the
  telemetry thread folds them into a three-second window and reads average,
  99th percentile and peak. Lock- and allocation-free on the audio thread.
- `TrackCost` (`crates/dsp/src/engine/cost.rs`): one track per block is timed
  round robin with the host's monotonic clock (`Engine::set_cost_clock`; wasm
  has none), smoothed, in hundredths of a percent of realtime on one core.
- Telemetry carries `load`, `trackLoad` and `realtime`; the status bar's CPU
  meter (`CpuMeter`) shows average and peak, and its tooltip the 99th
  percentile, the heaviest tracks, buses/master/mixing (what the tracks do not
  explain) and, from 70 %, a hint to raise the buffer or use Light quality.
- The meter is one counter for the user (`CpuMeterReading`): the larger of
  that playback load and NoDAW's share of the processor, read every second
  (`app.cpu_usage`, `useAppCpu`): the app and every plugin helper, the ones
  that already exited included — on Windows the helper job's accounting
  (`helpers_cpu_time`, `JobObjectBasicAccountingInformation`), on Linux and
  macOS the running process tree plus the reaped children's times
  (`cutime + cstime`, `RUSAGE_CHILDREN`; not yet checked there) — so
  `listen`, exports, the tracks prepared in the background and the
  automatic mix's measurements count while nothing plays. It warns from
  85 % of the processor (critical from 95 %) as well as from the playback
  thresholds; the tooltip says both. Checked on Windows: a songs export read
  14–20 % where the system's process times of `nodaw` and its helpers read
  15–19 % (16 cores).
- `background::set_playback_load` gives the scheduler the 99th percentile.
- The agent sees it too: while a song plays, `get_song` names tracks above
  15 % of the audio budget ("Heavy for playback: pad 22 % …", `heavyTracks`;
  `TrackLoadReader` feeds the tools from the telemetry).

## In-place insert parameters

- `RenderPlanDiffer` keeps only insert kinds in the graph's shape; changed
  parameters travel as `setInsertParams` (`InsertParamsDiffer`), so automatic
  mix rounds (compressor thresholds, EQ cuts, tilt shelves) and master
  loudness or tonal moves do not swap the graph.
- The playback service builds the new effects off the audio thread
  (`engine::inserts::prepare_insert_updates`): same kind, same latency and
  sidechain (checked against an effect built from the playing parameters), no
  plugin effect. Otherwise it swaps the whole updated plan. The audio thread
  moves the box into the slot (`EngineInsert::replace`), which crossfades from
  the previous effect over 10 ms (a second update during the fade keeps fading
  from the effect played before both); the leaving effects return through
  `Reclaimed::Inserts`. The wasm worklet keeps its plan and does the same
  (`inserts::apply_to_engine`).
- `playback.status` counts `structuralSwaps` and `inPlaceInserts`: changing a
  track's brightness on the reference project moved `inPlaceInserts` and left
  `structuralSwaps` unchanged.

### Effects keep their state

- `Effect::adopt` takes the parameters of the effect built off the audio
  thread and keeps the playing effect's state: `hpf`, `eq3` and `peq` (same
  band count; coefficients swapped, direct-form-I memory kept — a band waking
  from flat starts clean), `compressor` (envelope kept, makeup glides over
  5 ms), `loudnessGain` (ramps over 5 ms), `softClip`, `stereoImage` (same
  crossover) and `limiter` (same lookahead). Only other kinds (reverb, delay,
  amp, …) crossfade; the faded-out effect leaves through the reclaim ring
  (`Engine::take_faded_effect`, `Reclaimed::Effect`) once its fade ends, and a
  second update during a fade keeps fading from the effect played before both.
- The automatic mix keeps its chain's shape (`AutoMixChannel`): the
  parametric EQ is always there with `AUTOMIX_EQ_BANDS` bands (flat bands are
  skipped by the engine, so they cost nothing) and a compressor a flat source
  does not need stays at ratio 1. Measuring and remeasuring stems therefore
  only change parameters (`RenderPlanDiffer.structural` is false between
  rounds); the bypassed compressor costs about 13 ns per frame (0.06 % of a
  core per track).
- The playing effect is built again for the latency check only when it can
  differ (an effect with latency or an amp capture); the sidechain is compared
  by parameters, so a CloudSeed space is not built twice.
- Hosts that apply diffs where they render keep their plan with
  `RenderPlan::apply` (the wasm worklet follows every diff, so a fallback swap
  never brings old events back).

## Cheaper swaps and loop wraps

- `Engine::swap` calls `EngineInner::enter`: instruments take the position
  (shared samplers take over), freshly built inserts are already reset, so no
  insert resets on the audio thread (`a_fresh_effect_sounds_like_a_reset_one`
  keeps that true for every kind of the fixture). A hosted plugin effect
  seeks in `Effect::enter`, as ownership moves through a seek.
- A loop wrap is `Engine::wrap`: voices stop and instruments take the
  position; every insert, compensation delay, send and the safety stage keep
  running, so reverb and delay tails ring across the wrap (`Effect::wrap`
  lets a plugin effect move its transport); a graph still fading out after a
  swap wraps too and keeps fading. Release build with a CloudSeed
  hall on the fx bus: wrap 19 µs, a full seek 553 µs.

## Playback quality

Settings → Audio → **Playback quality** (`audio.playbackQuality`):

| Mode     | What changes                                                                                                                                                                                                                                                                                                  |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High     | Plays what exports render.                                                                                                                                                                                                                                                                                    |
| Balanced | No short-room bus (`fx-room`, about 1.8 % of a core).                                                                                                                                                                                                                                                         |
| Light    | Also: heavy reverb spaces (CloudSeed, JPverb) play the FDN, slimmable amp captures their smallest model, wavetable and six-operator voices hold at most 8 notes, sfizz loads with 24 voices, a 4096-frame preload and linear interpolation (`SamplerMode::LiveLight`), and the buffer is at least 512 frames. |

The plan side is `PlaybackQualityReducer`, applied only where the session
hands a plan to the engine (the session keeps the full plan, so exports and
auditions never play the reduced one); the engine side is
`playback.set_quality`, which forgets the instrument pool; the session then
sends the plan in the new quality as one swap, so samplers load with the new
settings. Exports, `listen`,
stem measurement and freezes always render at High. Reference project at
buffer 256 (High) vs 512 (Light; leaving Light restores the buffer it
raised): 17 % / 26 % peak vs 7 % / 10 % peak.

## Background scheduler

`src-tauri/src/background.rs`: `run(Priority, work)` runs niced (10). `User`
work (exports, `listen`) starts at once; `Normal` (stem measurement, take
preparation) and `Low` (music analysis, preset measurement, cache pruning)
share three slots, at most two per priority, so the two preset measurements
the background pass runs never take the slot stem measurement
needs; `Normal` goes first, and `Low` waits while playback's 99th
percentile is above 70 %. A long queue gives its slot back between jobs
(`background::yield_slot`): normal work goes first, and the music analysis
queue waits there while playback is busy. The rayon render pool leaves one core (two on four
cores or fewer) to playback and the UI. Live graph preparation runs on its own
normal-priority pool (`prepare_live`), so a plan swap never queues behind a
background render.
