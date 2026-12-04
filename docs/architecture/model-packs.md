# Model packs

## At a glance

- Model packs: a content pack may ship neural models (`pack.json` `models`, never next to instruments) as model files only — no code: each model names its runtime (`onnxruntime`, `whisper`, `sa3`) and the runtimes ship inside the app (`pnpm runtimes:fetch` into the gitignored resource folder `src-tauri/runtimes/`, run by `dev`/`build`; `nodaw_models::runtime`; ONNX Runtime for Linux, Windows and macOS arm64; libnodaw_whisper, libsa3 and LAME — the MP3 export's encoder, loaded from there first (`mp3_encode.rs`) — built from pinned sources on all three, the builds not yet checked on a platform (`UNCHECKED_BUILDS`: macOS whisper/sa3/LAME, Windows LAME) only warn in a release run when they fail):
  - What this build cannot run is silently absent — the native side offers, downloads and lists only models whose runtime it ships (`ContentIndex::for_runtimes`, files tagged `model` left out, store summaries) and the app shows a model feature or a way to its pack only when `ContentLookup.obtainable(kind)` (installed, or its runtime ships: `content.model_kinds`), so a build whose whisper or sa3 failed has no lyrics or SFX generation
  - The Studio setup offers model packs as third-party work with authors, models and a license accepted before download
  - A model pack downloads file by file (index `manifest` + `sources`, up to four addresses each): the authors' pinned addresses where they publish runnable files, NoDAW's conversions from the `models-<n>` release ([content-publishing.md](../content-publishing.md))
  - `crates/models` (`nodaw-models`) loads them only on request — `perception` (Audiobox Aesthetics + LAION-CLAP through `ort` with the app's ONNX Runtime) and `sfx` (Stable Audio 3 Small SFX through the libsa3 C ABI of sa3.cpp).
- `pnpm content:fetch --only perception-models,stable-audio-sfx` builds them (`catalog/models.mjs`, `scripts/content/models/export_perception.py` via `uv`).
- The only license exception is the Stability AI Community License and Gemma terms for `stable-audio-sfx`, which downloads only after the user accepts its terms (content index `acceptance`).
- `listen` takes `describe` for perceptual scores (with changes against the last listen of the range; no `describe`, no block):
  - `make_sfx` sets take `generate` while the Settings switch "AI sound generation" is on: each clip becomes a project sample `samples/gen-*.wav` (engine path `@project/samples/…`, registered before the edit is announced) and its own sound with a `generated` metadata line and `sample asset=`.
- `pnpm bench:sound` adds a perception column when the pack is installed; `node scripts/bench/sfx-generation.mjs --label <name>` runs the 30-prompt generation check; the agent eval hears for real with `NODAW_EVAL_LISTEN=1` (`listen_cli`, `stem_measure`; `NODAW_EVAL_PERCEPTION=off` hides the perception pack).
- Audio takes: the `music-analysis` pack (HTDemucs v4, Beat This!, Basic Pitch, lv-chordia chords and SwiftF0 (the vocal's pitch contour per sung beat) as ONNX, Whisper small through the `libnodaw_whisper` shim of whisper.cpp; `export_music_analysis.py`) and the `vocal-separation` pack (Mel-RoFormer, `export_vocal_separation.py`) are read by `nodaw_models::music` (`MusicAnalyzer`, `VocalSeparator`, own drum detector `crates/dsp/src/analysis/drums.rs`):
  - `src-tauri/src/models/music_analysis.rs` runs one job at a time app-wide at low priority, caches each `SongAnalysis` and its FLAC stems by file hash and `PIPELINE_VERSION` in `<app data>/workspace-files/derived/<sha256>/` (never analyzing the same content twice) and reports `music-analysis://progress`
  - `TakeAnalyses`/`TakeCardReader` (`Application/Projects/Takes`) follow the states and read a take as the card and score sketch of `src/Domain/Music/Takes` (`TakeSketchBuilder`; a sibling ACE-Step `.json` wins for tempo, key and meter (a tempo twice the tracked one splits the beats, `TakeRegrid.retempo`) and its lyric tags place the sections where their lines are sung in the transcription (`TakeLyricSections`/`TakeLyricMatcher`: words in order, tags the generator skipped passed over, starts snapped to the music's phrase boundaries); a take bar of another length (a generated song's two-beat bar before a chorus, `TakeBarBeats`) is named on the card and plays at its pace on a song bar of its beats (`section turn meter=2/4`, which `set_song` also takes as text), a whole-take clip running on through it and not starting again in a repeat of its section it still covers; the card's energy map — `Energy:` per section occurrence, per-bar intensity and voice-height curves, the singer's range — from the bars' mix and vocal loudness and the contour, tiers low/mid/high/peak relative to the take, `TakeEnergyMeter`/`TakeIntensity`; `read_track` of a vocal audio track adds `vocalMap`, the voice on the song's bars through its clips' plans, `SongVocalMap`, and `listen` flags sections whose arrangement does not follow it — every vocal track counts, the backing rendered per section without the vocal tracks through the stem analysis and cache, `ListenVocalFollow`/`SectionBackingStems`, an estimate from the score only where nothing renders; Files and the board draw the contour, `VoiceContour`).
- `pnpm bench:takes --label <name> --renders <bench:sound run>` scores the sketches of the reference renders (analyses cached in `target/take-analysis-cache/`) into `reference-runs/takes-<label>/report.md`; the eval group `takes` reads fixture analyses (`tests/Support/Takes/Fixtures`).
- Takes in songs: `take B = f3 "takeB.mp3"` declares a project audio file, `track vox take=B stem=vocals role=lead` is an audio track (no sound; `stem=original` plays the file itself, any audio file of the user's) and `vox chorus audio from=21 bars=8 [at= gain= semitones= warp=off formants= fade= separation=auto|clean|fast]` plays the take's bars (as the card numbers them) — a clip longer than its section plays on over the following sections (`PerformedAudioClip.following`, `TakeClipTimeline`), so `from=1 bars=<all>` on the first section plays a whole take — while `audio warp=off [offset=<s>] [bars=<song bars>]` plays the file as it is (no analysis needed for `original`):
  - `TakeClipPlanner` (Domain) maps the take's beats onto the song's and picks the transposition (refusals: bars outside the take, another meter; warnings beyond 0.75–1.5× or ±5 semitones), `AudioTrackResolver` compiles the track to the engine's `clip` kind (`crates/dsp/src/clip.rs`) once `TakeClipStore` (`Application/Projects/Takes`, shared by playback, exports and the tools) has the take's analysis and the prepared clip: `takes.prepare_clip` warps and transposes through Signalsmith Stretch (MIT, `crates/fx-sys/vendor/signalsmith-stretch`, `nodaw_dsp::warp`) into `<cache>/takes/<hash>.wav` (`@takes/…`, never saved; beyond 2 GiB the least recently used are pruned at start).
- Vocals play the covering clean region, else HTDemucs while the clean vocal is asked for; the session compiles again when it arrives (the fast clip plays until the clean one is prepared), and exports and `listen` wait for it.
- A save carries the played stem files as `samples/take-<sha8>-<file>` (put back into the derived store on open); MIDI export leaves audio tracks out.

NoDAW runs optional neural models, each shipped in a **model pack**: a content pack that holds model weights instead of instruments. The runtimes that run them ship inside the installer; no model does. Nothing loads until a pack is installed and asked for. With no pack, the app behaves exactly as without the feature.

| Pack                | Model                                                                                                                            | Runtime                                                                        | License                                                                                                                                              | Size    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| `perception-models` | Audiobox Aesthetics (fp32 ONNX) and LAION-CLAP `larger_clap_music_and_speech` (int8 ONNX)                                        | ONNX Runtime 1.30 (`ort`, `load-dynamic`)                                      | CC-BY-4.0 (Audiobox), Apache-2.0 (CLAP), MIT (ONNX Runtime)                                                                                          | 652 MB  |
| `stable-audio-sfx`  | Stable Audio 3 Small SFX (GGUF, DiT Q8_0, SAME-S F32, T5Gemma Q8_0)                                                              | libsa3 from sa3.cpp `3602b87` (C ABI V1, ggml linked in, AVX2 baseline)        | Stability AI Community License; Gemma Terms of Use; MIT (sa3.cpp, ggml)                                                                              | 1.24 GB |
| `music-analysis`    | HTDemucs v4 (fp32), Beat This! `final0`, Basic Pitch `nmp`, lv-chordia ensemble, SwiftF0 0.3.0 (ONNX); Whisper small q5_1 (ggml) | ONNX Runtime 1.30; libnodaw_whisper (whisper.cpp v1.9.4 + NoDAW C shim, ABI 1) | MIT (Demucs code, author-declared for the weights, see below), MIT (Beat This!, lv-chordia, SwiftF0, Whisper, whisper.cpp), Apache-2.0 (Basic Pitch) | 468 MB  |
| `vocal-separation`  | Mel-Band RoFormer vocals, Kim (fp16-stored ONNX)                                                                                 | ONNX Runtime 1.30                                                              | author-declared MIT (weights, see below), MIT (code)                                                                                                 | 486 MB  |

**Runtimes ship with the app.** `pnpm runtimes:fetch` (run by `pnpm dev`, `pnpm build` and `build:no-bundle`; `scripts/fetch-runtimes.mjs`, `scripts/content/catalog/runtimes.mjs`, `scripts/content/build/runtime-builder.mjs`) puts this platform's libraries into `src-tauri/runtimes/` (gitignored, a Tauri resource) with their license texts in `runtimes/licenses/`: Microsoft's ONNX Runtime 1.30 for Linux x64, Windows x64 and macOS arm64 (from Microsoft's signed NuGet package `Microsoft.ML.OnnxRuntime` 1.30.0, pinned by SHA-256) (1.30 has no Intel macOS build; 44 MB on macOS), and libnodaw_whisper and libsa3 built from their pinned sources on Linux (GCC), Windows (MSVC, static C runtime) and macOS (Apple clang, CPU backend without Metal or Accelerate, deployment target 14.0). The same step builds LAME 3.100 (LGPL, its own shared library) for the MP3 export on every platform. Builds not yet checked on a platform (`UNCHECKED_BUILDS`: whisper, sa3 and LAME on macOS, LAME on Windows) only warn when a release build fails, and that build ships without them. The app sets `nodaw_models::runtime::set_dir(<resources>/runtimes)` at start; examples and benches find the checkout's `src-tauri/runtimes` (or `NODAW_RUNTIME_DIR`). A pack names the runtime of each model (`runtime`: `onnxruntime`, `whisper` or `sa3`) and carries no code: a library file is refused in any pack, so nothing executable is ever downloaded, and one pack serves every platform. Checked on Linux and Windows before the move; the macOS runtime and the bundled layout are not checked on a Mac yet, and a notarised macOS build must sign the dylibs in `Resources/runtimes` (open with the first macOS release).

What a computer cannot run is not shown, and nothing says why. The native side filters the content index by the runtimes this build ships (`ContentIndex::for_runtimes`: a model whose runtime is missing is left out with the files tagged with it, `PackFile::model`, and a model pack with no model left is not offered) and lists an installed pack's models only when they run here (`ContentStore` summaries). The app asks `ContentLookup.obtainable(kind)` — installed, or a kind whose runtime this build ships (`content.model_kinds`, `nodaw_models::runtime::model_kinds`) — before it shows a feature or a way to its pack, so a pack not yet in the index is still asked for where it would run: the Effects page's **Make a sound effect**, the Settings switch for AI sound generation, the take preview's and audio clip's links to the analysis and vocal-separation packs, and the assistant's studio overview and `listen` perception note. A pack with some of its models left is offered and downloaded with those: music analysis runs without Whisper lyrics where libnodaw_whisper is missing (the analysis names no lyrics model; the Whisper weights are not downloaded). That happens on a platform whose unchecked whisper or sa3 build failed in the release run (the run's summary shows the warning).

**Downloads come from several hosts.** A model pack is published file by file ([content-publishing.md](../content-publishing.md)): files their authors publish in a form the app runs download from the authors' pinned addresses, NoDAW's conversions and texts from the `content-<n>` release, and each file may list up to four sources tried in turn (`content.download`, `PackDownload::download_files`).

The Studio setup's AI models section presents every model pack as third-party work NoDAW does not include: its authors, the models it brings to this computer, its license (linked), size, and a license the user accepts before it downloads (every model pack, not only the license exception of Stable Audio SFX).

Building on Windows needs `uv` for the ONNX exports and, for the native libraries, Visual Studio's C++ tools and CMake from cmake.org named by `CMAKE` (a MinGW CMake first on `PATH` cannot drive MSVC; [windows.md](../windows.md)).

## Pack format

`pack.json` lists either `instruments` or `models`, never both. A model entry has:

- `id` (namespaced under the pack);
- `kind` (`perception`, `sfx-generator`, `music-analysis`, `lyrics` or `vocal-separation`);
- `version` and `description`;
- `runtime`: the app runtime of its kind (`onnxruntime` for perception, music analysis and vocal separation, `whisper` for lyrics, `sa3` for the generator);
- `files`: a role mapped to a file; every role the kind needs must be present;
- `options` for the generator: `variant` and the encodings;
- an optional `attribution` line.

Validation rules (`src-tauri/src/content/manifest/models.rs`):

- `.onnx`, `.gguf`, `.json` and ggml `.bin` files are accepted only in a model pack, and only when a model entry names them; library files (`.so`, `.dll`, `.dylib`) are refused in every pack;
- license texts (`.md`, `.txt`) travel with the files unnamed;
- a file may name the one model it belongs to (`model`); an install without that model's runtime leaves it out.

The license allowlist gains exactly one named exception:

- `LicenseRef-StabilityAI-Community` and `LicenseRef-Gemma`, accepted for the `stable-audio-sfx` pack alone;
- the content index must carry `acceptance` terms for such a pack, and only for it;
- `content.download` refuses it until `acceptedTerms` is set.

The Content page shows the summary and the license documents before the download. Acceptance is recorded in the content preference per install; removing the pack clears it.

## Building the packs

```sh
pnpm content:fetch --only perception-models,stable-audio-sfx,music-analysis,vocal-separation [--install]
```

`scripts/content/catalog/models.mjs` pins every file:

- downloads by URL and sha256 (the app downloads them from the same address);
- the ONNX exports from `scripts/content/models/export_perception.py`, run through `uv` with pinned packages. Every export is checked against PyTorch before it is kept: ≤1e-3 for Audiobox, cosine ≥0.95 on a music-like probe for the int8 CLAP towers (0.997–0.999 on the reference songs).

The export drops Audiobox's padding mask: a short last window is passed unpadded, within 0.03 points of the original predictor.

`laion/larger_clap_music` is not used: its Hugging Face conversion maps every text to nearly the same embedding (cosine 0.999 between unrelated texts).

## Perceptual scores (`listen describe`)

`analysis.listen` takes an optional `describe` list. The same render that feeds the DSP metrics is scored:

- Audiobox Aesthetics over 10 s windows at 16 kHz;
- CLAP over 10 s windows at 48 kHz (log-mel computed in Rust and checked against the Hugging Face extractor), cosine against each description.

`ListenPerception` surfaces production quality, enjoyment and the matches, plus the change against the last listen of the same range. Absolute values are weakly calibrated: changes of the same range are what count.

Validation on the reference songs (`perception_degradations` example, first 30 s of each song):

| Degradation                      | PQ fell | Mean ΔPQ | Mean ΔCE | Distortion contrast |
| -------------------------------- | ------- | -------- | -------- | ------------------- |
| Hard clip ×8                     | 10/10   | −1.58    | −1.60    | +0.21               |
| Low-pass 800 Hz, 24 dB/oct       | 8/10    | −0.61    | −0.39    | +0.03               |
| Off-key layer +1 semitone, −6 dB | 9/10    | −0.39    | −0.31    | +0.02               |
| Mono collapse                    | 0/10    | 0        | 0        | 0                   |

Production complexity did not respond, and usefulness tracks quality: both stay in the benchmark only. Both models hear mono, so width stays a DSP finding. Of the contrast prompts only the distortion one moved, so it is the one automatic contrast.

`listen` adds the block only when the caller passes `describe`, so the default output stays DSP-only.

The level 2 check (real hearing in the agent eval) was run on 7 October 2026. The agent eval's request set ran twice with real hearing (`NODAW_EVAL_LISTEN=1`): once with the perception pack hidden, once with it. The six final scores both arms could render were compared with `pnpm bench:sound --compare nodaw100-l2-A nodaw100-l2-B`.

|                          | Without the pack    | With the pack    |
| ------------------------ | ------------------- | ---------------- |
| Final production quality | higher on 6/6 songs | lower by 0.1–0.5 |
| Final content enjoyment  | higher on 5/6 songs | lower            |
| Prompt tokens            | 6.0 M               | 9.3 M (+55 %)    |

Loudness and true peak were the same within 0.4 dB. This is one run per arm.

With no benefit shown, the scores stay a diagnostic: the system prompt does not mention them, and the `listen` description offers `describe` only for a user who asks whether a render sounds like something.

`pnpm bench:sound` adds a `PQ/CE/PC/CU` column when the perception pack is installed. `--compare` shows `ΔPQ/ΔCE`.

Cost on a Ryzen 7 9700X:

- load 1.5 s;
- about 0.24 s per 10 s of audio for both models;
- 1.2 GB peak RAM.

## Text-to-SFX (`make_sfx generate`)

`models.generate_sfx` loads libsa3 and the GGUF set once (about 2.5 s) and generates on a blocking worker, one request at a time:

- progress goes to `models://sfx-progress`;
- `models.cancel_generate_sfx` stops it between diffusion steps;
- clips come back as 24-bit WAVs at 44.1 kHz with their resolved seed and the onset after any leading silence.

A clip becomes a project sample `samples/gen-<sound>-<hash>.wav`, registered with the engine under `@project/samples/<name>` before the edit is announced. Its sound recipe looks like this:

```
generated model=stable-audio-sfx/small-sfx@1.0 seed=7 seconds=2 prompt=heavy wooden door slams shut
sample s asset=gen-door-1-6d689ad0.wav level=0.5 tune=0 start=0.015 keytrack=off
env amp a=0.0001 d=0.25 s=1 r=20 -> amp
```

- The `generated` line is compiler-side metadata; it never reaches the plan.
- The stored audio is what plays.
- The prompt and seed are kept for regenerating; the model may sound different in another version.
- The Effects page (rail → Effects) makes an effect from a description directly: four clips (seeds 7–10) of the chosen length become one effect of the user's sound effect library, its samples kept in `<app data>/sound-effects/` (`sound_effects.*`), and reach a project only when it uses the effect. Where the pack is missing the page shows its card (size, license, terms, progress); where the switch is off, a button that turns it on. The studio overview tells the model which of the three holds (`SoundEffectsOverview`).
- A save writes only the generated samples a recipe plays.
- An exported song credits the generator ("Powered by Stability AI").

The "AI sound generation" switch in Settings:

- is off until the generator pack is installed;
- turns on when its terms are accepted;
- can be turned off at any time.

While it is off, `make_sfx` does not advertise `generate`, no model loads, and a `generate` entry is resolved as a catalog description with a note.

Quality check: `node scripts/bench/sfx-generation.mjs --label <name>`, 30 prompts (`scripts/bench/sfx-generation-prompts.txt`) across UI, impacts, foley, creatures, weather, machines and ambiences. It writes clips, the built-in recipe equivalents, `report.md` and a listening page to `reference-runs/sfx-generation-<name>/`.

On run `nodaw110`:

- 112.5 s of audio in 91 s, about 2.5–3.9 s per clip with the model resident;
- CLAP ranks a clip's own prompt first among the 30 prompts for 14 clips and in the top 3 for 18 (chance: 1 in 30).

Stable Audio 3 Small **Music** would be a sensible follow-up: same runtime and pack format, another GGUF DiT.

## Audio takes (`music-analysis`)

An audio file added to a project (Files, a drop on the window or a chat attachment: MP3, WAV, FLAC or Ogg Vorbis up to 64 MB; Ogg Opus is refused at import, there is no permissive pure-Rust Opus decoder here) is analyzed natively on the CPU in the background:

1. decode (`nodaw_models::audio`), 44.1 kHz stereo — streamed into a bounded buffer: the declared rate (8–192 kHz) and channels (1–8) are checked before any audio is decoded, the 20-minute limit while decoding (a small file of long silence never expands past it), and the cancel flag every 65 536 frames;
2. **separate** with HTDemucs v4 into drums, bass, other and vocals (7.8 s segments, 25 % overlap, linear transition weights, no random shift so the result is deterministic; the STFT, iSTFT and overlap-add run in Rust);
3. **grid** with Beat This! over its own log-mel front end (1500-frame chunks, peaks above zero within ±3 frames), then NoDAW's grid: the beats thinned by dynamic programming to one pulse at the median period (a double-time passage keeps its on-beats), gaps of a silent break filled, bars on the phase most downbeats agree on, the tempo as the least-squares slope of beat time, 6/8-style meters when six, nine or twelve fast beats make a bar;
4. **notes** with Basic Pitch on the bass (30–400 Hz), vocals (80–1400 Hz) and other stems (onset 0.6, frame 0.35, 120 ms), the note creation ported to Rust; the bass made monophonic and folded to its register, the vocal line reduced to its fundamental and kept only where someone sings;
5. **chords** with the lv-chordia ensemble over a port of `librosa.hybrid_cqt` (tuning estimated as librosa does; checked bin for bin against librosa on test tones) and its Viterbi decoder over the `submission` dictionary;
6. **key** from the chroma, the chord tones and the bass, weighted with how well the chords fit each key (diatonic share, tonic, opening chord);
7. **drums** (own DSP, `crates/dsp/src/analysis/drums.rs`): per-band flux peaks for kick, snare, toms and cymbals; kick and snare told apart by the absolute balance of the hit (a kick's lows stand 8 dB or more over its mids, a snare's at most 4 dB, whatever else the stem holds), an electronic kick also by a low-mid body without wires, a drum machine's snare also as a high-mid noise burst; cymbals told apart by decay;
8. **vocal activity** from the vocal stem against the mix per beat, and **lyrics** with Whisper on the sung spans only;
9. **vocal contour** with SwiftF0 (Lars Nieradzik, MIT; `model.onnx` of swift-f0 0.3.0 unchanged, fetched at a pinned commit and hash; `crates/models/src/music/contour.rs`) on the vocal stem at 16 kHz in the package's windows (1875 frames, 11 before and 10 after for context, frames peaking under 1e-3 silent), 60–1400 Hz, a pitch and a voicing confidence every 16 ms — kept as one `vocalContour` entry per sung beat inside the vocal spans: the median MIDI pitch of its voiced frames (fractional, cents kept), the voiced share and their mean confidence; a continuous f0 tracker rather than more notes, because cutting a contour into notes is where transcription errs (Basic Pitch's notes stay the melody);
10. **bar features** for the structure analysis (chroma, chord, 20 mel bands, the mix's LUFS and the vocal stem's `vocalLoudness`, vocal share, onset density).

The result is a `SongAnalysis` (`crates/models/src/music/analysis.rs`, TypeScript bindings generated into `src/Application/Audio/Types`), stored with the four stems (24-bit FLAC) in `<app data>/workspace-files/derived/<sha256>/` and carried in the project as `files/<sha256>.analysis.json` (manifest `files[].analysis = { version }`, set by the save), so a project opened without the pack still has its takes' analyses. `PIPELINE_VERSION` invalidates the cache when a model or a step changes. Every analysis read from the cache or a project file passes `SongAnalysis::validate` first (its file, the pipeline version, finite facts in range, sorted times inside the take, bounded lists and texts, 12/20 feature dimensions, well-formed stem hashes); a project file's analysis of another pipeline version is not used on open and the take is analyzed again; an earlier one is kept aside in the derived store so the new analysis keeps its clean vocal regions (a clean vocal does not depend on the pipeline). An analysis that came with a project lacks the stems; they are made again (keeping its clean vocal regions) when the pack is installed. One job runs at a time app-wide, below normal priority, cancelable (a canceled queued job reports idle, and asking again queues afresh); progress arrives as `music-analysis://progress`. A job that finishes for the open project makes a new project revision (no Undo step), so autosave and recovery carry the result.

Measured on a Ryzen 7 9700X (8 cores), 8 intra-op threads (15 were slower: 41 s against 33 s for the separation), CPU only:

| Take                           | Separate | Grid  | Notes | Chords | Lyrics | Total  | Peak RAM |
| ------------------------------ | -------- | ----- | ----- | ------ | ------ | ------ | -------- |
| Owner's hard rock take, 3:25   | 32.6 s   | 3.5 s | 6.5 s | 2.1 s  | —      | 46.9 s | 2.9 GiB  |
| Russian song with vocals, 0:57 | 11 s     | 1.5 s | 1.6 s | 1.0 s  | 7.6 s  | 20.1 s | 2.5 GiB  |

The networks load stage by stage and leave right after, ONNX Runtime runs without its CPU arena: with the arena the analysis peaked at 8.4 GB.

Pipeline 3 adds the vocal contour and the vocal loudness: on a 2:21 sung take the analysis took 39.2 s against 40.9 s for pipeline 2 (run to run noise); the new steps cost 0.4 s (SwiftF0 inside Notes, 2.5 → 2.9 s) and 0.2 s (the vocal stem's loudness inside Features), about 1.5 %, with the same peak memory.

On NoDAW's reference songs rendered to audio the analysis finds the score's tempo exactly (±0.1 BPM), the meter (6/8 for the jig; two-beat bars are read as half bars of 4/4) and the key on every musical song (D lydian reads as D major).

## The take card and sketch

`src/Domain/Music/Takes` reads an analysis as music: a bar grid (16 steps to a 4/4 bar), a chord per bar as a Roman numeral with a diatonic prior, the form (phrases on the 4-bar grid at the phase where each phrase differs most from the one before, bar by bar; sections between strong boundaries, at most 16 bars, the same material sharing a letter; silent edge bars left out of the comparison), section names (chorus = repeated sung material with energy and repeated lyrics; verse, pre-chorus, bridge, intro/outro, break/inst), and per section's first occurrence the groove, bass, melody and a keys hint in the clip forms the agent writes. The lead is the sung melody, or for an instrumental the top line of the `other` stem when most of its onsets hold one note (rated by that share; such a line that is the whole part replaces the keys hint). The result is a score that parses and compiles (placeholder role sounds, level and space macros on every track; chord numerals and slash basses avoid `#`, which starts a comment) and parts of at most 8000 characters: the card (facts, form, a short chord loop and a few lyric words per section, the energy map, confidence, an index of the parts), the sketch on it when it fits or in parts of its own, then each section's exact material — every note with step, length in steps and confidence, every drum hit with its lane and velocity. A generator's metadata file next to the take (`take.json` with ACE-Step's `bpm`, `keyscale`, `timesignature` — `4`, `3/4`, `6` for 6/8 —, tagged `lyrics`) wins for tempo and key and names the sung sections; its meter regroups the tracked beats into bars of that meter (features rebuilt from the overlapping bars), or, when the bar is not a whole number of tracked beats, is reported and left out.

**Energy map.** The card also says where the take's energy and its voice rise and fall (`TakeEnergyMeter`, `TakeEnergyMapper`, `TakeEnergyWriter`). Every number is relative to the take: the mix's and the voice's loudness as power means against the median bar and the median sung bar, the voice's register from the contour (10th–90th percentile, median, the highest held pitch and its bar) and its height against the singer's median. One unit of intensity is 1.25 standard deviations of the take's own bars (mix 1.5–4 dB, voice 1.5–4 dB, pitch 2.5–5 semitones), so a flat-mastered take still shows its contrasts; while the voice sings, mix, voice level and height weigh 0.35/0.3/0.35, and the score makes a tier, low < mid < high < peak (`TakeIntensity`). The card gets one `Energy:` line per section occurrence in form order — the tier and why (the measures that moved it, in units of a clear change for this take, or that the band alone set it), the band (the take's mix) and the voice in dB, sung bars, the register (10th–90th percentile of the steady sung beats weighted by length, their median and highest, so the top is never under the range), sung notes per sung bar and the share held a beat or longer, and the band's onsets per beat (drum hits and notes of every stem; the heading gives the take's median bar for reference) — two curves bar by bar grouped by section (intensity in its tiers, ▁▂ low · ▃▄ mid · ▅▆ high · ▇█ peak; the voice's height on eight levels with `·` for no voice and `?` for singing without a steady pitch) and the singer's register on a `Vocal:` line. Notes in the details are spelled in the take's key, as in the card. A card that would pass its 8000 characters keeps the facts, form, chords, curves, range, confidence and index and moves every occurrence's `Energy:` line, then the lyrics, then the per-bar curves to parts of their own, leaving a compact line of every occurrence's tier and the parts to read; the curves go on over lines of 64 bars, every bar kept (a 20-minute take included). The details write notes without Basic Pitch's activation as a velocity (it was read as loudness) and add the melody of every later occurrence whose voice sings another line or the same one at least two semitones away (a last chorus an octave up). On real takes the belted parts read high and the intros and outros low; loudness alone would not have done it there, the masters are within ±2 dB.

**On the song's bars.** Once a take's vocal (or the take itself, `original`) plays in a song, `read_track` of that audio track adds `vocalMap` (`SongVocalMap`, `TakeVocalMapper`): each song bar mapped back through its clips' plans (and each line says which take bars it plays, at what speed and transposition; a bar of those sections no clip plays says so) — the beat maps the engine warps by, so `at`, `beat`, a clip carried over later sections, tempo changes and `warp=off` land where they sound — and measured as above, pitches as heard after the clip's transposition, one line per section occurrence and one per bar. `listen` compares it with the arrangement (`ListenVocalFollow`): every vocal track counts (per section the most intense voice leads, so separate verse and chorus takes and simultaneous voices work), and each section's backing is measured — the song's plan with its vocal tracks muted (and without their clips), so clip gain and fades, automation, buses and master play as they do, rendered over the section in windows of at most 30 s through the automatic mix's stem analysis and cache (`SectionBackingStems`, `ListenBackingMeasure`; an unchanged song is not rendered again) and joined into the section's loudness and transients per bar. A canceled `listen` stops waiting for these renders at once (they are shared and finish into the cache). Where nothing renders (dev:web) an estimate from the score stands in (`ScoreBackingEstimate`: stem loudness and fader scaled by note activity) and the finding says so. Each finding gives the section it is compared with (its voice's tier, backing and onsets) and both ways out — fill this section or thin out the calmer one. A section whose voice is more intense than another's while its backing plays at least 1.5 dB quieter is reported as under-arranged, so is a high or peak section less than 1.5 dB fuller than one two tiers calmer (a peak chorus arranged like the low verse) and a peak under the song's median, a calm voice under a backing 2 dB over the median while a more intense section is quieter as over-arranged — at most four sections named. A section's register on the song is read from each clip's beats placed and transposed by that clip, weighted by how long each sounds. The Files preview draws the contour under the section bar and the Song board a faint pitch line inside vocal audio clips (`TakeContourLine`, `VoiceContour`). The eval scenario `takes-vocal-energy` (with `NODAW_EVAL_LISTEN=1`) gives the agent a synthetic sung take (`EvalVocalTake`: a calm verse, a chorus belted 9 dB louder and a fifth and more higher) and checks, by rendering and measuring the backing per section and independently of `listen`'s verdict, that every chorus's backing is at least 1 dB louder than every verse's.

The agent reads a take with `read_project_file` (it waits for the analysis, stopped with the turn; without the pack it says where to get it); the turn context gives each take a one-line summary. Files shows a waveform and the analysis state on the tile; the preview plays the take or one stem (Web Audio, an audition outside the edit lock), jumps by section, runs the clean vocal pass and makes a new song of the sketch (one Undo step).

`pnpm bench:takes --label <name> --renders <bench:sound run>` analyses the reference renders (cached by content and pipeline version in `target/take-analysis-cache/`) and scores the sketches against the scores into `reference-runs/takes-<label>/report.md`. Pipeline 2 on the `m9-final` renders:

| Measure                              | Result      |
| ------------------------------------ | ----------- |
| Tempo within 0.5 BPM                 | 10/10       |
| Meter                                | 10/10       |
| Key (tonic and mode)                 | 10/10       |
| Chord per bar, root / root and third | 0.93 / 0.92 |
| Section starts within one bar (F)    | 0.83        |
| Kick / snare onsets within 50 ms (F) | 0.83 / 0.76 |

Known misses: the rock intro's 4 bars share half their chords with the verse and merge into it; a house kick under a clap on every other beat and the lo-fi and synthwave snares are partly missed. The agent eval group `takes` (`NODAW_EVAL_SCENARIOS=takes`) runs on two of these analyses as fixtures.

**Whisper size.** On the sung take above (about 50 s of vocals): `base` q5_1 2.3 s with many wrong words, `small` q5_1 7.6 s close to the sung text, `large-v3-turbo` q5_0 26.2 s nearly word for word. A 3-minute song with two minutes of singing would spend about a minute in turbo, beyond the 90 s budget of an analysis, so the pack ships `small`; turbo is the upgrade when the budget allows.

**HTDemucs provenance.** The weights (`955717e8-8726e21a.th`) carry no explicit grant from Meta; their author publishes them on Hugging Face (`adefossez/HTDemucs`) with `license: mit`, trained on MUSDB18-HQ (academic) and 800 internal songs. NoDAW ships them under that author-declared MIT license with this provenance (`PROVENANCE-htdemucs.txt` in the pack).

## Clean vocals (`vocal-separation`)

Mel-Band RoFormer for vocals (Kimberley Jensen) is the second separation pass, only for vocal audio that plays in a song or when the user asks for it in a take's preview. The export (`scripts/content/models/export_vocal_separation.py`) keeps the STFT out of the graph, runs the time attention two mel bands at a time (all 60 at once peaked at 9 GB in ONNX Runtime, two at a time at 4.4 GB) and stores the weights as fp16 cast back to fp32 when the session loads (930 MB → 480 MB); the ONNX path agrees with PyTorch to 50 dB.

The pass runs at about twice real time on the CPU (57 s of a song in 119.5 s, 4.4 GB peak), so a whole 3-minute take would take about six minutes. **Region mode** is therefore always on: a request names the spans a song uses (or, without spans, the take's sung spans); each gets 2 s of context, touching spans merge, separated spans are not done again, and each is stored as `vocals.clean.<start ms>-<end ms>.<sha8>.flac` and listed in the analysis (`stems.vocalsClean` with the separation that made it, `<model id>@<model version>/<CLEAN_VOCALS_VERSION>`; `vocalSeparation`: `demucs`, `partly-clean` or `clean`). A stored region counts as done only while its model is the installed one and its file is there with its hash; otherwise it is separated again. Regions commit one at a time — the new file, the analysis listing it, then the files it replaced go — so a cancel or a failure keeps everything committed before it. Analyses go before clean vocal passes in the queue.

Without a reference recording of the voice, the bleed is compared where nobody sings: the quietest seconds of the vocal against its loudest are −39 dB with HTDemucs and −103 dB with Mel-RoFormer on the sung take above.

**Mel-RoFormer provenance.** The author's card (`KimberleyJSN/melbandroformer`) declares `license: mit`; some redistributions of RoFormer separation weights (the unblend release metadata) label them CC-BY-NC-SA-4.0. NoDAW ships it on the same terms as HTDemucs (`PROVENANCE-mel-roformer.txt` in the pack).

## Takes in songs

A take's stem — or the audio file itself — plays inside a song as **audio clips** of an audio track:

```
take B = f3 "takeB.mp3"
track vox take=B stem=vocals role=lead
vox chorus audio from=21 bars=8
mix vox level=-2 space=0.2

take G = f4 "my-guitar.wav"
track gtr take=G stem=original role=keys
gtr intro audio warp=off offset=0.5
```

- `take <name> = <file id> ["<file name>"]` names a project audio file by its stable id; the name is only for reading. An audio track has `take=` and `stem=` (`vocals`, `drums`, `bass`, `other`, or `original` for the file itself — any audio file of the user's) and no sound; it gets the role's mix like any track. Its clips are kind `audio` (implied on an audio track) with `from` and `bars` — the take's bars as its card numbers them, on the metadata meter when a sibling `.json` regroups them — and optionally `at=` (the section's bar it starts on), `gain=` (dB), `semitones=` (else the song's key), `warp=off` (the take's own speed), `formants=keep|shift` (default keep for vocals), `fade=` (ms, default 10; `fadein=`/`fadeout=` set one end), `mute=on` (the clip stays but neither prepares nor plays) and `separation=auto|clean|fast`. A clip longer than its section plays on over the following sections, warped at each one's tempo while they keep the take's meter (it stops, with a warning, at a section of another meter or at the song's end), so one clip `from=1 bars=<all>` on the first section of a song built on the take's form plays the whole take without seams; a later clip on the same track that overlaps it is reported. Without `from` a clip plays the file as it is (`warp=off`): from `offset=` seconds, for `bars=` song bars or to the file's end — for the `original` stem this needs no analysis at all, so a recording plays as soon as it is in Files.
- `TakeClipPlanner` (`src/Domain/Music/Takes`) plans a clip: the take's tracked beats of those bars (a bar without its meter's count is split evenly; the take's last bar when the file ends inside it keeps the take's pace and fills only its share of the song's bar instead of being stretched over it) and the song's beats over the section and the following ones (`PerformedAudioClip.following`, `TakeClipTimeline`), the transposition (the nearest move of the take's tonic onto the song's, −5..+6; drums never move), and what to say: bars outside the take or a section of another meter refuse the clip (agent batches leave it out under `notApplied`, `TakeClipScore.problems`); a tempo ratio outside 0.75–1.5×, a shift beyond ±5 semitones or another mode play with a warning.
- Vocals play the clean (Mel-RoFormer) region that covers the clip, else HTDemucs (`auto`, which also asks for the clean vocal of the clip ±2 s); `clean` waits silent for it, `fast` never asks. When the clean vocal arrives the analysis changes, the clip store reads it again and playback compiles anew; the prepared fast vocal of the same bars keeps playing until the clean clip is prepared, so the swap has no gap. Exports and `listen` wait for clean vocals being made (at most 15 minutes, or until stopped), so a file never mixes the two.
- Preparation is native: `takes.prepare_clip` decodes the stem window (±1 s) — or the take's own file for `original` — resamples it to 48 kHz and warps it through **Signalsmith Stretch** 1.4.0 (MIT, vendored in `crates/fx-sys/vendor/signalsmith-stretch`; `nodaw_dsp::warp`): one continuous stream whose input and output lengths follow the beat map chunk by chunk, latency taken off with `outputSeek` on the region's own first samples, real audio read past the last beat. The result is `<cache>/takes/<sha256 of the request>.wav`, weakly shared with the graphs that play it (`@takes/…`, the frozen-stem store); it is never saved in a project and is made again on another computer. One preparation runs at a time at low priority; `takes.cancel_clip` stops one.
- The engine's `clip` instrument (`crates/dsp/src/clip.rs`) plays all regions of a track sample-exactly with fades, follows seeks and is reused across plan swaps; it allocates nothing while playing. The automatic mix measures audio tracks like any other (their regions count as activity).
- Clips play only files that are really on this computer: `takes.sources` lists the fast stems and clean regions whose files exist with the content hash the analysis records, the planner picks among those (a missing stem leaves the clip silent with a warning, Auto falls back to the fast vocal and asks for a clean one), and a preparation request carries the source's hash, so the prepared-clip cache never serves audio of an older source and the native side refuses a file that changed. Native preparation also bounds the request against the decoded audio (each beat stretched at most 8× either way, beats inside the file; a clip played as it is only has to start inside it and ends where the file does), waits for its turn and decodes cancelably. The prepared-clip cache keeps 2 GiB between sessions (least recently used pruned at start).
- A clip of the `original` stem plays the file the project already holds, so a save adds nothing for it. A save carries, for every take stem any song plays (read from all scores, opened or not), the source it plays — the fast stem or, for vocals, the clean region that covers the clip; a clip still waiting for its clean vocal carries the fast one — as `samples/take-<sha8>-<file>`, each checked against its recorded hash, from the derived store or else from the project file being replaced. A save never fails for a take: a take that is gone or not analyzed carries nothing, and a played stem found nowhere is left out with a logged warning. An open puts them back into the derived store, so the song plays on a computer without either pack; stems no clip plays any more leave the file. MIDI export leaves audio tracks out and says so; DAWproject writes each region as its own disabled audio clip (its audio with the region's gain, placed at its beat with its fades) next to the per-track and bus stems.
- Waiting stops when asked: `listen` and `export` pass the turn's signal, UI exports stop with the song view, and a stopped caller leaves a preparation (the last one to leave cancels it natively). A clean vocal request counts only once acknowledged; a refused one (no pack, failure, cancel) is asked again when the packs change. The clip store holds only the open project's takes (reads that cross a project change are dropped, a removed take takes its work with it) and a bounded set of waveforms.
- UI: the Song board draws a clip as a DAW does — across every section it plays, each cell drawing its piece of the prepared clip at that piece's seconds (the take's bars dimmed while it is prepared), with its fades over its ends and its gain; while an audio track is selected the transport shows its tools (`SongAudioTools`, `AudioToolContext`): Move (drag the clip by bars or, with Snap on Beat, by beats — `beat=<n>` of bar `at`, placement only, no new preparation — its edges trim the start or end), Slip (the take's audio slides under the clip), Fades (drag from an end; handles show at the top corners) and Gain (drag up or down along the level line), each drag shown as it happens (cursor, handles, a readout of what it writes) and written once on release (`AudioClipDrag`, `AudioClipDragReadout`), plus Cut (a click on the clip's own bar lines) and split at the playhead where it plays on over a later section (the scissors show a dot while the playhead stands there; the rest becomes that occurrence's own clip on the nearest beat of its section's meter, the fade-in stays on the first part and the fade-out goes with the rest, a rest in a section of another key keeps the clip's transposition, and of a section that plays more than once only the occurrence cut in changes; in its own section a cut trims the start, `AudioClipCut`), repeat in the section after the occurrence it was picked in and mute (`mute=on`: not prepared, not played) (`AudioClipActions`); keys 1–5 pick the tool, E splits, D repeats, 0 mutes — the actions wait while the edit lock holds, by key as by button; a clip that plays on under the next section's own clip shows a mark at its end, and one that starts past its section's end (it plays nothing) is drawn dashed in the section's last bar; **Add audio track** under the tracks (a project audio file or one from this computer) and audio files dropped on the board become tracks playing the file as it is from a section (`AudioTrackPlacer`; while the edit lock holds dropped files only join the project's files); the Clip drawer edits the take and stem, the bars (dragged on the take's waveform, by the take's sections or by number), transposition, warp, formants, gain (with Normalize to a −1 dB peak, `AudioClipNormalize`), fade in and out, mute and separation, with what really plays (reading, preparing, waiting for or no clean vocal, missing, failed, Clean, Fast) and the take's warnings; the cell menu opens a clip in the drawer or deletes it; Files → a take → **Use in song…** adds a stem (or the original) of one of its sections or of the whole take from a section of the active song, and a file that is not analyzed as it is. The panel edits a clip played as it is by its second and song bars, and its warp switch turns it into the take's bars from bar 1. Every edit is one Undo step.

Measured on this computer (debug build, the stretcher compiled at -O2): an 8-bar vocal clip prepares in 0.30 s, a 65 s one in 0.95 s, so a 3-minute vocal takes about 3 s (bounds: 1 s and 10 s). Checks in `crates/dsp/tests/take_warp.rs`: a click track warped from 100 to 120 BPM lands within 2 ms of the grid, a transposed sine is within 5 cents, kept formants stay near the original envelope while shifted ones move, the stream has no jump where the ratio changes, the same input gives the same clip.
