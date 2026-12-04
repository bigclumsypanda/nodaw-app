# Sounds and instruments

How a track's sound is chosen and shown, how clips are edited, and how sounds are found and ranked. Built-in presets: [factory-library.md](factory-library.md). Content packs: [content-packs.md](content-packs.md).

## The Sound tab

- The Sound tab (`SoundDrawer`): is the one place a track's sound is chosen — the board's sound button and its menu's Change sound select the track and open it (`SongWorkspace` counts the requests, `SongDrawerRequests`):
  - It is laid out for someone new to music software, like GarageBand's Smart Controls, with every choice in view (no selects or folded panels): the instrument on the left (`SoundBrowser`: what plays now drawn as its instrument with Listen; kinds of instrument as a column — For this track (`SoundSwapModel`), All, the library's shelves (`SoundShelfSorter`, `SoundBrowserModel`, glyphs in `SoundBrowserConfig.ts`), Plugins; one search; the sources the list holds as chips with counts (recorded, modeled, synth, GM); rows with readable names where ▶ plays the track with a sound before a click keeps it, `useSoundTrial` over the shared `SoundAudition`: one tried sound, `PlaybackSession.preview` keeps it apart from the canonical text, so a reload of the same text plays it on and nothing measures or prepares it; Stop or the transport stopped ends it, paused before the solo comes off), shaping in the wide middle (Quick controls as cards with an icon and a plain hint, `SoundControlCard`/`SoundControlKindsConfig.ts`; Ready-made finish as chips grouped by instrument, `SoundChainGroupsConfig.ts`; Amp and cabinet; the plugin's parameters always open as a grid, `SoundPluginControls`) and the plugin's own tools and the recipe text on the right.

## The Clip tab

- The Clip tab (`ClipDrawer`): shows the piano roll, or a drum clip's step grid, with how the clip plays beside it, every choice in view (`ClipPlayPanel`: the style as chips with one line on what it does, its settings, the phrasing and the recorded articulation; `ClipChoiceChips`).
- There is no clip text view: only a scratch clip is edited as text.
- The roll (`ClipPianoRoll`) has a piano keyboard down its side, names the key above it and zooms and scrolls like other DAWs' editors (`useRollZoom`, `ClipRollZoomConfig.ts`: Ctrl+wheel zooms the time around the pointer, Ctrl+Shift+wheel the rows, Shift+wheel scrolls sideways, the middle button drags; buttons in its corner).

## Instruments look the same everywhere

- Instruments look the same everywhere (`src/Application/Instruments`, `Views/{Components,Hooks,Models}/Instruments`): One vocabulary of 79 instruments in 18 families (`Instrument`, `InstrumentsConfig.ts`; families are the plugin kinds plus voices), each with its own drawing (`InstrumentGlyphs.ts`, the plugin kinds' drawings where the instrument is the family's picture) and name (`instruments` namespace: instruments, families, track roles).
- `InstrumentRecognizer` reads what a sound plays from its words (`InstrumentWordsConfig.ts`: two-word names, nouns, broad words, generic words that never decide a name, context that narrows — a bass among strings is a double bass, a kit among 808s a drum machine): its name first, then a kit is a kit, then the other texts' nouns, then the broad words, then the role (`ROLE_INSTRUMENTS`).
- `TrackInstrument` reads a track (its library sound's id, its name, the sound's tags; `inScore` for a track or layer of a score).
- Every surface draws a track as a `TrackBadge` (its instrument on its role's color, role and instrument on hover): the board's track headers, the Mix strips, the inspector, the Songs page rows (`TrackLineup`):
  - A line-up as `InstrumentChip`s (`InstrumentTally`: Home's recent projects, the inspector's song overview)
  - A pack's instruments by family with filter chips (`PackInstrumentGroups`, `InstrumentFamilyFilter`), each with ▶ that plays it on its own through the engine as a track would — a kit a groove, anything else a two-bar phrase inside its playable range (`InstrumentAuditionPlans`, `InstrumentAuditionConfig.ts`, `useInstrumentAudition`; a standalone plan like the Effects page's auditions, refused while its pack is off)
  - The Sound tab and the plugin presets draw their sounds the same way, and a plugin's tile draws the instrument its name names when it plays that family.
- Role colors are eight chart hues (`SongRoleColors.ts`), one per score role.

## Preset review, sound search and shelves

- Preset review: `pnpm bench:presets --label <name> [--rank-only]` renders one role phrase per built-in preset through the sound benchmark and ranks every role by perceptual scores (Audiobox PQ/CE/CU) and how well the render matches its own description (CLAP), into `reference-runs/preset-review-<label>/ranking.md`:
  - The catalog is culled and extended by it.
- Synth presets may carry an instrument chain (`SoundPresetChainsData.ts`: `pad-lush`, `pluck-room`, `lead-delay`, `synth-bass` and the pack chains), kept only where the review scored them better.
- `find_sounds` ordering lives in `SoundSearchRanker` (instrument nouns by whole id words and tags, two-word names such as "hang drum" as one noun, the named role, the effects family first for an effect request and one-shots aside otherwise, then the quality order) and ranks library presets and plugin sounds in one list (`SoundQualitySearch`, `SoundQualityOrder.ts`, [plugin-host.md](plugin-host.md) "Sound choice by quality"): prepared sounds (project plugin sounds, `plugin-library/…`), plugins the user marked professional or good, the other plugin sounds of the requested kind of instrument, recordings and the user's libraries, modeled, samplers and plugins known for other instruments, GM, built-in synths, plugins marked basic (an electronic request puts every plugin before the built-in synths):
  - Each result carries `tier` (a finished plugin sound reads `plugin`, with `rated` when the user marked it)
  - What a plugin plays comes from the curated `PluginProductCatalog.ts` (stable ids first, vendor + product name otherwise; no quality: that is the user's mark) or its name (`PluginKindGuess`, `PluginNameKindsConfig.ts`), and the Plugins page shows each plugin's mark, kinds of instrument (chips with their own drawings, `InstrumentKindGlyphs.ts`, all on until the user turns one off) and sample wait in view (`plugins` preference `quality`: `{ quality?, disabledKinds? }`)
  - `PluginKindFit` decides whether a plugin fits the request and leaves it out of a kind the user turned off, and the studio overview names the plugins the user marked
  - `NODAW_SEARCH_REVIEW=1` runs the realistic queries of `SoundSearchReviewConfig.ts` against the installed library.
- The agent sees the library on shelves by kind of instrument (`SoundShelvesConfig.ts`, `SoundShelfSorter`, `LibraryShelves`) and the plugins by plugin and by kind of effect (`PluginShelves`, `PluginEffectTypes.ts`): a studio overview ends every chat turn's context and the MCP project context (`SoundShelves.studio`), `browse_sounds` lists one shelf, `find_sounds track=<id>` lists a track's alternatives (the Sound picker's `SoundSwapModel`, now in `src/Application/Audio`) and `details` tells one sound in full:
  - `write_tracks` notes a role default as a placeholder and the masking finding of `listen` points at alternatives.
- Style-card templates carry starter clips and a reverb space, so `make_template` plays untouched (`tests/Support/StyleCardTemplates.test.ts`).
