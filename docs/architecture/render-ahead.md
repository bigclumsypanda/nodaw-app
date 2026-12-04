# Render-ahead: tracks prepared in the background

## At a glance

- Render-ahead: heavy tracks (samplers, plugins, modeled voices, amp captures; Settings → Audio → Prepare tracks in the background: Heavy tracks/All tracks/Off, `AudioPreference.renderAhead`) are rendered in the background — instrument plus instrument chain, before the fader — by sections keyed by what reaches them (`RenderAheadPlanner`, `RenderAheadState` mirrors the engine's chase; SHA-256 via `@noble/hashes`), so an edit re-renders only the sections it reaches and a track is cut only where it rests (no note or pedal 5 s before the cut; a track that never rests is one section):
  - `render_ahead.bounce` (`src-tauri/src/render_ahead`) renders sections with the export factories after a 2 s pre-roll and chase, keeps one file per section and joins them with a 1 024-frame crossfade into `@bounced/<key>.wav`, at low background priority (`RenderAheadStore`: one preparation per four cores, heaviest first, superseded ones canceled).
- The compiler finds the tracks to prepare before the automatic mix (`RenderAheadPlanner.candidates`), which measures a track whose stem is ready from it (`StemPlanBuilder.prepared`: the stem plus the track's own `fx` chain; the mix stems play every ready stem; keys follow the file, an earlier measurement of the instrument is kept) while the opening overlay holds back measuring the tracks it waits for (`PlaybackRenderAhead.measurable`), and swaps ready stems in as its last step (`stem` instrument, chain inserts dropped, automation slots shifted), the session recompiles as stems become ready and plays a track live again when its stem would not load:
  - The bounce tap undoes the center pan law so the stem is the chain's own output
  - Prepared stems are mapped from disk and played from a per-stem ring and landing pads a reader thread fills (`render_ahead/mapped.rs`; the audio thread never touches the mapping, offline renders read it directly), no size limit: they give way only when the disk's free space falls under a reserve (a tenth of the volume, 2–20 GiB, `BounceStore::budget`), checked after every preparation (the status bar shows the open project's share and the whole beside the app's memory — `owners.json` records the projects of each key, `RenderAheadDisk` reads it again when a preparation finishes or the cache is cleared — and Settings clears them)
  - Keys hash everything that reaches the stem (notes by their order in the key, not the song-wide ids an edit elsewhere renumbers, `PlanNoteIds`; the stem measurements alike), so files never go stale (LRU eviction; the active song's files pinned by `render_ahead.pin`, which drops other songs' sections at once; stems and sections written sparse by `filesystem::sparse`, so silence takes no disk and sizes count allocated bytes)
  - A project open or song switch asks the disk for the song's stems before its first plan (`render_ahead.stored`, `RenderAheadRecall`), so a song opened again plays them at once, and the opening overlay waits for the rest, with **Play live meanwhile** (`RenderAheadOpening`)
  - The agent's tools compile with the same lookup (`preparedTracks`) and every render shares the preparations instead of rendering a plugin beside them (`MixedCompilation` asks `RenderAheadStore.prepareNow` for the tracks not ready — `listen`, MCP `export`, the songs export —, the opening plays an empty `clip` for each track it waits for, measurements hold up to 45 s for a track being prepared, measurement keys follow what is heard (a track's and the whole mix's), UI exports wait in `PlaybackExportBarrier` for the same preparations and every held measurement, `listen`/`export` hold one project-and-song stamp for the whole call (`MusicToolCompiler.stopped`), urgent preparations at most six with extra engines by free memory, a preparation canceled while it waits for its background turn leaves at once (`background::run_cancellable`), natively one preparation per stem key and per section key, the songs export leases its stems until the native export read them (`render_ahead.lease`/`release`), a freeze plays a track's raw MIDI and copies a matching stem)
  - Timeline instruments stay silent while the transport stands (`Instrument::set_held`) and an open plugin window keeps the engine rendering while stopped
  - A track whose plugin window is open, kept live from its menu, or whose clip the Clip tab shows so the notes and drum hits auditioned there sound (`keepLiveForClip`; three reasons kept apart, forgotten on another song), plays live
  - Badges on the track header and a status-bar chip show the state.

Playback computes every track live in one audio callback. Samplers, plugins,
modeled voices and amp captures are what make that callback heavy, and on a
weak machine they are what turns into dropouts. Render-ahead renders those
tracks in the background into audio and plays that audio instead; a track
plays live while its audio is being prepared and again after an edit until
the edited part is ready.

## What a prepared track is

The track's **instrument and its instrument chain** (amp, cabinet — the
inserts `TrackPlanBuilder` puts first and `StemPlanBuilder` measures for the
automatic mix) before the fader: the heavy part, and the part no mix move
touches. Everything after it stays live — the track's own `fx` chain (edited
while the song plays), the role chain, the automatic mix's EQ and compressor,
ducking, fader, pan, sends, buses and the master. So remix rounds, mix moves
and live fader rides never re-render a track.

A track stays live when:

- its plugin's window is open (the window needs the running plugin:
  `PluginEditorSessions` asks the session to play the track live before it
  opens the window, and lets it be prepared again when its windows close), or
  the user chose **Always play live** in the track's menu — two reasons kept
  apart (closing a window never drops the user's choice), both forgotten when
  another song or project loads (track ids are reused);
- it already plays audio (`stem`, `clip`) or has no notes;
- automation moves its instrument (`filterCutoffHz`) or a chain insert, or a
  chain insert listens to another track;
- the mode is `auto` (Settings → Audio → **Prepare tracks in the
  background: Heavy tracks**, the default) and the track is light: only
  samplers, plugins, modeled voices (`RENDER_AHEAD_HEAVY_KINDS`) and tracks
  through an amp capture are prepared. **All tracks** prepares every track
  that can be; **Off** none.

## Sections and keys

A track is cut into the song's sections (`performed.markers`; ones shorter
than 4 s join the one before, at most 256) — but **only where the track is
quiet**: no note held and the sustain pedal up from 5 s before the cut (the
2 s pre-roll plus a 3 s release guard) to the cut. Where a note sounds across
a section start (a pad, a drone, a pedalled piano), the sections around it
stay one, so no held note is ever struck again mid-way; a track that never
rests is one section. Each section has its own key
(`RenderAheadPlanner`, SHA-256 through `@noble/hashes`) over what reaches it:

- the format, engine, sample rate, the instrument (its `node` left out), the
  chain, the tempo map and the hashes of the packs the instrument reads;
- the track's events from 3 s before the section (the 2 s pre-roll plus room
  for an instrument's latency) to its end plus the join;
- the state the engine's chase restores at that point (`RenderAheadState`
  mirrors `crates/dsp/src/engine/chase.rs`): the notes still held, the last
  keyswitch taps, each controller's last value, the bend and the last raw
  MIDI per status and first byte.

Notes are named in a key by the order they first appear in it
(`PlanNoteIds`), not by their plan id: the expansion numbers notes through
the whole song, so one note more in the intro of one track renumbers every
later note of every track, while an id only pairs a note's start with its
end. The automatic mix's stem measurements hash their stem plans the same
way (`StemPlanBuilder`).

A drum track (role `drums`) plays all the time, so no section start finds
it resting and it would stay one section, rendered whole for any edit. Its
sounds are struck, never held, though: it is cut at every section start and
warms up 6 s instead of 2 s (`RENDER_AHEAD_DRUM_PRE_ROLL_FRAMES`, the
request's `preRollFrames`), so a crash struck before a section rings out in
its warm-up and a hit struck again by the chase there has died away before
the section starts.

So an edit changes the keys of the sections it reaches and only those render
again; the stem's own key covers all section keys. The native side
(`src-tauri/src/render_ahead`) keeps one file per section
(`<cache>/bounced/regions/<key>.wav`) and joins them into the stem
(`<cache>/bounced/<key>.wav`, engine path `@bounced/<key>.wav`).

## Rendering

`render_ahead.bounce` renders the one-track plan with the **export
factories** (sfizz at its freewheel quality, plugins offline with their
settle and warm instances), so a prepared track plays what an export plays.
A section renders like `listen` renders a range: the engine seeks 2 s before
it and chases, then keeps the track's own output (its tap, before the master
and the safety stage, latency removed so the audio sits on the timeline)
from the section's start to its end plus 1 024 frames; the last section runs
on until its tail is silent (at most 10 s). Sections join with a linear
crossfade over those 1 024 frames.

Because cuts lie where the track rests, a section's pre-roll starts in
silence: what can differ from one continuous render is a release that rang
on for more than 5 s across the cut, and the sampler's round-robin and
random choices, which restart at a section (a seek restarts sfizz's random
stream). Measured on the synth voice (`render_ahead::tests`): the stem equals
the continuous render (peak difference below 1e-4). The tap is after the
bounce track's (centered, 0 dB) fader and pan; the center's pan law is undone,
so the stem is the chain's own output and the real track fades and pans it
once — `a_prepared_track_plays_through_its_live_mix_as_the_live_track`
renders a whole graph with a panned, faded track, an amp-like chain and a
live soft clipper after it, prepared and live, and finds them equal within
1e-4.

Preparations run through the background scheduler at low priority
(`background::run(Priority::Low)`: they wait while playback is busy and give
their slot back between sections), one per four cores and at most three at
once (`PlaybackRenderAhead`), heaviest track first. A newer plan cancels the
preparations it no longer needs (`render_ahead.cancel`); a failed track plays
live and is tried again after two minutes.

## Playing prepared tracks

The compiler takes the ready stems as an input, like measured stems
(`RenderPlanCompileInput.prepared`, `RenderAheadStore`). It finds the tracks
to prepare before the automatic mix (`RenderAheadPlanner.candidates`: what a
prepared track holds is set by then), so the mix can measure their stems
(below); as its last step, after automation found its slots,
`RenderAheadPlanner.apply` drops the candidates a lane moves and swaps a ready track's instrument for
`{ kind: "stem", params: { path: "@bounced/<key>.wav" } }` and drops its
chain inserts (automation slots after them move down). The session
recompiles when stems become ready (several finishing within 1.5 s swap
once); the swap is a structural plan swap with the engine's 10 ms
crossfade, while stopped or playing. Song exports play the session's plan,
and the agent's tools (`listen`, MCP `export`) compile with the same lookup
(`MusicToolSetDependencies.preparedTracks`), so they reuse the prepared
tracks too.

A prepared stem is **mapped from disk, not decoded** (`render_ahead/mapped.rs`,
`memmap2`): a song of prepared tracks holds no decoded audio in NoDAW's
memory. The audio thread never touches the mapping: a reader thread copies
the next 3 s of every playing stem into a 4 s ring of atomic samples the stem
owns (allocated and touched up front), plus short copies of the audio after
the latest four seek targets (0.5 s "landing pads": the play position, a loop
start). The audio thread plays the ring, else a pad covering its position,
else silence — a seek into a stretch neither holds is silent for the few
milliseconds the reader needs (it looks every 5 ms) instead of a page fault
on the callback. A seek inside what the ring holds (a plan swap's new graph
entering at the playing frame) keeps the ring, so swaps have no gap; a loop's
start is a pad from its first pass on. A pad is replaced under a sequence lock: the audio thread copies with bounds checked against one snapshot of the pad's start and keeps the block only if the pad's version did not move, else plays silence. Offline renders (exports, `listen`)
read the mapping directly. About 2.3 MB of ring and pads per prepared track.
A plan whose stem would not load (the file went missing) plays those tracks
live again (`PlaybackSession.apply` falls back, `RenderAheadStore.forget`).

While the transport stands (a preview note, an open plugin window) the
timeline instruments — stems, clips, prepared tracks — stay silent and keep
their position (`Instrument::set_held`); an open plugin window keeps the
engine rendering with the timeline standing, so the plugin hears its own
keyboard and the capture mode's instruments can be auditioned.

Disk: a cache of content-addressed files. A key hashes everything that
reaches the stem (format version, engine, instrument, chain, tempo, the packs'
hashes, the events and chased state), so a file never goes stale and nothing
is ever invalidated: an edit asks for new keys, an unchanged song finds its
files again. There is no size limit and no setting: files go only when the
disk runs short, so the prepared tracks always leave a reserve free — a
tenth of the volume, at least 2 and at most 20 GiB (`BounceStore::budget`:
what they use plus the free space beyond the reserve; nothing is pruned when
the disk cannot be read). Checked at startup and after every preparation,
least recently used first (a file is touched whenever a song looks it up or
a preparation finds it), never a pinned file, a stem a song plays nor a file
a running preparation uses (`BounceStore::use_keys`). The active song's
stems and sections are pinned (`render_ahead.pin`, `BounceStore::pin`,
`RenderAheadPins`: whenever its keys change); a pin drops every other
section no preparation uses at once — sections only spare an edit of the
active song some work and hold the stem's audio a second time (a 3 min song
of 13 tracks is about 0.9 GB of stems and as much again of sections) — while
other songs' stems, what opening those songs again plays, stay until the
budget needs room. Stems and sections are written sparse
(`filesystem::sparse::SparseWriter`): every aligned 64 KiB block of zeros
stays a hole the file system does not allocate (NTFS once the file is
marked sparse; ext4, btrfs, xfs and APFS by themselves), so a track's
silence takes no disk and the file reads back sample for sample; sizes and
budgets count the allocated bytes (`allocated_len`). On a set of real songs a
third of the stems' blocks were exact silence. The store forgets failures no
plan wants and remembers at most 512 ready stems beyond the current ones.
`owners.json` beside the stems records which projects use each key (the
preparation, pin and look-up requests name the open project), so the status
bar shows the open project's share and the whole (`RenderAheadCacheChip`,
`RenderAheadDisk`, read again when a preparation finishes or the cache is
cleared; beside the app's memory: `app.memory_usage`, the app's process and
the plugin helpers it started) and Settings → Audio shows both and clears
them.

A song opened again plays its stems from the first plan the engine loads:
on a project open or a song switch (`PlaybackRenderAhead.reset` →
`RenderAheadStore.beginSong`, `RenderAheadRecall.reset`) the session asks
the disk once for every stem key of the song's first compile
(`render_ahead.stored`: complete files, touched) and, when that changes what
the store knew — stems another session or an earlier visit left, or one the
disk's reserve removed since — compiles again before loading
(`PlaybackRenderAhead.compiled`); after that only an edit's new keys are
asked. So the tracks a song left prepared need no plugin, sampler or
measurement start: their plugins never load, the automatic mix finds their
stem measurements in its own disk cache, and the opening has nothing to wait for.

The opening overlay waits for that first preparation (`RenderAheadOpening`): once
the song's plugins play it lists the tracks still prepared and their count,
and opens the song when each is ready or failed, or at once on **Play live
meanwhile** (the tracks keep preparing and swap in when ready). Edits after
that never bring the overlay back.

Speed while the user waits: the opening's preparations are urgent
(`bounceTrack(…, urgent)`): all cores but two prepare side by side
(`RenderAheadStore` urgent workers) as user work (`background::Priority::User`,
no background slot, no wait while playback is busy), and a track's missing
sections spread over up to three engines (`URGENT_ENGINES`, sections balanced by
length; each engine loads the instrument once more). Background preparations
after the opening keep one engine and a low-priority slot. A preparation renders
for its track tap alone (`Engine::process_stems_only`): the master's safety stage
(an 8× oversampled true-peak backstop per sample) was a third of a preparation's
CPU on macOS arm64 and its output was thrown away. Measured on an M1 (8 cores,
the Numb cover: 12 tracks, 3 min): 60 s → 34–36 s, 1.9 → 3.5 cores busy; the rest
is the longest single-section track (a sampled string section through sfizz's
sinc interpolation, already NEON through SIMDe), which no split can shorten
without a seam.

## Measuring prepared tracks for the automatic mix

The automatic mix measures each track's instrument, instrument chain and own
`fx` chain at a unity fader (`StemPlanBuilder.stem`), and the master measures
the whole mix twice (`#premaster`, `#master`); a prepared track is the first
two of those as an export renders them. So a track whose stem is ready is
measured from it (`StemPlanBuilder.prepared`: the `stem` instrument, then
only the track's `fx` chain inserts, no notes; same windows), and the mix
stems play every ready stem in its track's place. Measurements are keyed by what is heard, never by where it is read from: a track measured from its stem keeps the
key of its instrument's stem (`StemPlanBuilder.choose`), and the mix stems
hash the mix with the tracks as their instruments, so a track becoming ready
— or played live again (its plugin window, Always play live, render-ahead
off) — never measures the track or the mix again. A stem whose file went
missing fails for a while only (`STEM_TRANSIENT_FAILURE`), and the store's
`onTransientFailure` makes render-ahead forget it, so the track is measured
live and prepared again.

While the opening overlay waits for a song's tracks, measuring them would
render each heavy instrument twice side by side: once for the stem, once for
the measurement. The session holds those measurements back
(`PlaybackRenderAhead.measurable`, `RenderAheadStore.awaits`): a stem that
renders the instrument of a track the opening waits for — the track's own
and the mix stems — waits until the track is ready (then it reads the file),
failed or played live (**Play live meanwhile**); both notify the session,
which recompiles. Meanwhile the engine plays an empty `clip` in each such
track's place (`PreparedTrackLookup.waiting`, playback only), so its plugin
never starts beside its own preparation. After an edit a track's
measurement waits the same way for at most `RENDER_AHEAD_MEASURE_HOLD_MS`
(45 s, `RenderAheadStore.preparing`), then measures the instrument live;
the session compiles again when that hold ends.

Renders the user waits for share the preparations instead of rendering the
instruments beside them: `listen`, MCP
`export`/`export_to_project` and the songs export compile through
`MixedCompilation`, whose first stage asks the store to prepare the
compilation's tracks that are not ready (`RenderAheadStore.prepareNow`:
first in the queue at user priority, a low-priority job of the key canceled
and started again keeping its finished sections, kept through playback's
next plan, waited for up to `RENDER_AHEAD_DEMAND_WAIT_MS`), so they render
stems. The urgent preparations run at most `RENDER_AHEAD_URGENT_WORKERS` at
once, a track's sections spread over a second or third engine only while
memory allows (`engines_for_memory`), a preparation the plugin host refused
for memory starts again shortly and keeps its waiters, and two
preparations of one stem never render it twice (`BounceStore::preparation`).
A freeze of a track whose stem holds the instrument alone at unity copies
the stem (`FrozenStore::adopt`).

A stem measurement renders little but the file and the `fx` chain, so its
cost was the engine's safety stage (the 8× true-peak backstop per sample) and
an 8× true peak of every candidate window that the stem metrics never read.
The window choice and the stem metrics now skip that true peak
(`loudness::measure_levels`), and the backstop's detector (`TruePeakMeter`)
sums the eight interpolated points side by side, tap by tap: the same
summation order per point, so the same bits, about 3.6× faster per channel
on an M1 (also for playback, exports and `listen`).

Measured on an M1 (8 cores, the `target/debug` app, the Linkin Park covers
project; checked on macOS only): a switch to the Numb cover (13 tracks,
3 min) with nothing prepared or measured cost 283–306 CPU seconds (app and
plugin helpers) and 56–60 s until idle when the instruments were measured
live beside their preparation; measuring the stems instead, 208–210 CPU
seconds and 49–50 s; with the faster detector and no unused true peak as
well, 151–160 CPU seconds and 37–39 s (241 CPU seconds, 47 s with the
instruments measured live on that build). Against measuring live on the
same windows, a track's stem measures within 0.06 LU in loudness and 0.7 dB
in sample peak (the sampler's random and round-robin choices restart at a
different seek; one track 0.25 LU and 1.7 dB), so the automatic mix's
decisions stay within one 0.5 dB step (two live runs differ from each other
as much) and the master's EQ and loudness are the same.

## Numbers

The reference songs (`tests/Support/ReferenceSongs`, installed packs), every
256-frame block of the whole song timed on one thread as the device asks for
it, in percent of the block's real time (5.33 ms), on a 4-core profile
(`taskset -c 0-3` on a Ryzen 7 9700X), live and with the `auto` tracks prepared
(`render_ahead::tests::manual_render_ahead_playback_cost`, 2026-10-14):

| song           | prepared tracks | prepare | live avg / p99 / worst block | prepared avg / p99 / worst block |
| -------------- | --------------- | ------- | ---------------------------- | -------------------------------- |
| ambient        | 3               | 2.9 s   | 9.9 / 12.0 / 18.7 %          | 8.2 / 11.3 / 19.2 %              |
| celtic-jig     | 5               | 1.3 s   | 4.3 / 5.9 / 6.6 %            | 3.5 / 4.9 / 7.5 %                |
| chiptune       | 2               | 0.4 s   | 5.3 / 6.4 / 8.8 %            | 5.1 / 6.8 / 7.6 %                |
| house          | 1               | 0.4 s   | 6.3 / 8.6 / 13.5 %           | 5.9 / 7.4 / 9.6 %                |
| jazz-trio      | 5               | 5.7 s   | 12.5 / 17.2 / 72.4 %         | 3.4 / 3.6 / 4.7 %                |
| lofi-hiphop    | 2               | 9.1 s   | 16.4 / 21.1 / 35.1 %         | 5.3 / 6.2 / 8.1 %                |
| orchestral-cue | 8               | 3.1 s   | 9.4 / 10.9 / 21.5 %          | 6.7 / 7.7 / 12.5 %               |
| piano-ballad   | 2               | 7.0 s   | 11.5 / 13.8 / 28.4 %         | 4.3 / 5.4 / 10.5 %               |
| rock-band      | 4               | 10.6 s  | 16.5 / 24.3 / 33.8 %         | 3.6 / 4.2 / 5.4 %                |
| sfx-set        | 0               | —       | 4.8 / 5.3 / 7.3 %            | (nothing heavy)                  |
| synthwave      | 0               | —       | 5.9 / 7.1 / 10.2 %           | (nothing heavy)                  |

No block of either run missed its time on this machine, so the dropouts the
task describes for a weak laptop do not show here; what the table shows is
the headroom: the sampler and amp songs fall to a quarter of their load and
their worst blocks (a sampler's voice starts) from 28–72 % to 5–10 %. A
laptop core three to four times slower would put the live worst blocks of
jazz-trio, lofi-hiphop and rock-band over the budget and the prepared ones
well under it. What stays live (synth voices, reverbs, buses, the master)
is the rest: ambient's load is its reverbs.

## Where to look

- Native: `src-tauri/src/render_ahead/{mod,store,mapped}.rs`,
  `src-tauri/src/commands/render_ahead.rs`, the `@bounced/` route in
  `plugin_host/factory.rs`.
- Compiler and session: `src/Application/Audio/Models/{RenderAheadPlanner,
RenderAheadState,RenderAheadStore,PlaybackRenderAhead}.ts`,
  `Config/RenderAheadConfig.ts` (mirrors the native pre-roll, join and
  section limits).
- UI: Settings → Audio (`RenderAheadSettings`), the track header's
  `TrackRenderAheadBadge`, the status bar's `RenderAheadChip`, the track
  menu's Always play live.
- `dev:web` prepares nothing (its worklet has no files); every track plays
  live there.
