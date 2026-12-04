# Your own sample libraries

## At a glance

- Your own sample libraries: the Content page's **Your sample libraries** (Add folder…/Add file…, drop; the library plays where it is; `UserLibraryImporter`, `content.pick_library`/`add_library`/`locate_library` in `src-tauri/src/commands/user_libraries.rs`, only picked or dropped paths) makes a user pack of an SFZ folder, SF2 bank (each preset), Decent Sampler `.dspreset`/`.dslibrary` (`.dsproduct` refused as encrypted), Bitwig multisample or DrumGizmo kit (`src-tauri/src/content/library`: `sources.rs` finds and unpacks, `sfz_flatten.rs` (legacy encodings via `text_encoding.rs`, `¥`/`\` separators), `sfz_keyswitch.rs` (SFZ `sw_last` keyswitches → one articulation layer per keyswitch without `sw_*`), `sfz_pitch.rs` (a shared `transpose` played at written pitch; ranges and keyswitch keys follow `note_offset`/`octave_offset`), `drumgizmo.rs` (hits mixed to stereo in the pack, power → velocity layers, MIDI map or General MIDI keys, chokes → `off_by`), `decent.rs` with keyswitches → articulation layers, `multisample.rs`, `metadata.rs` role/tags/range/drum map, `import.rs` measures every instrument with `nodaw_dsp::sampler::level::ReferenceLevel` like `content:report` and installs atomically).
- A user pack (`manifest/user.rs`): id `user-…`, `origin: "user"`, license `user-owned` (never published or collected), `library: { path, format }` (absolute, or `library` inside the pack when unpacked from an archive; left out of the pack hash), its files listed with sizes in `library.json`:
  - The engine (`PackLibrary` in `crates/dsp/src/sampler/pack_files.rs`) plays its flat SFZ through `sfizz_load_string` as if in the library folder and only listed size-matching files there (`scan_flat_sfz`).
- Verify and the summary report a moved library (`library.missing`, Locate…).
- Locks record `origin: "user"`; elsewhere a track plays the role default with `missing-user-library`, or its frozen stem (`UserLibraryTrackResolver`, `PluginTrackFreezer` freezes sampler/SoundFont tracks; Sound drawer **Your library** card).
- `find_sounds` ranks them with recordings (tier `user`, `source=user`).

The user adds a library they own — paid or free — and NoDAW makes it a
**user pack**: its instruments join the Sound picker, `find_sounds` and the
shelves, play with their articulations, and are never copied into a project
or shared.

## Adding a library

Content page → **Your sample libraries**: **Add folder…**, **Add file…**, or
drop a folder or file on the section (`data-file-drop="library"`). The native
side accepts only a path picked in its own dialog or dropped on the window
(`content.pick_library`, `content.add_library`,
`src-tauri/src/commands/user_libraries.rs`); the import runs off the main
thread and reports `content://progress` in the `import` phase.

| Source                               | What becomes an instrument                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Folder                               | every `.sfz`, `.sf2` (each preset), `.dspreset` and folder with `multisample.xml` below it (10 levels, 256 instruments; `include(s)/` and `module(s)/` folders hold SFZ parts, not instruments); a folder of programs that read `../Samples` is read through the folder above only inside the folder the import may read (the folder picked or named) |
| `.sfz`, `.dspreset`                  | that file, reading only inside its own folder; one that reads `../Samples` names the folder to add instead (what a preset names grants nothing; the assistant's import reads like a pick)                                                                                                                                                             |
| `.sf2`                               | each preset, by bank and program; bank 128 is a kit with the General MIDI drum map                                                                                                                                                                                                                                                                    |
| `.dslibrary`, zipped `.multisample`  | unpacked into the pack first (sfizz cannot read from a zip)                                                                                                                                                                                                                                                                                           |
| `.dsproduct`                         | refused: it is encrypted; the Decent Sampler plugin plays it                                                                                                                                                                                                                                                                                          |
| DrumGizmo kit (folder or kit `.xml`) | one drum kit; its hits are mixed to stereo inside the pack (below)                                                                                                                                                                                                                                                                                    |

A library plays where it is; only an archive is unpacked into the pack.
Adding the same folder or file again replaces its pack under the same id
(`library.source`, left out of the hash; Locate… moves it along). A user pack is only ever made here: a folder
install or a download of one is refused.

## Conversion (`src-tauri/src/content/library`)

Every instrument becomes one flat SFZ in the pack (`sfz/<name>.sfz`), with
every sample path relative to the library folder and written last on its
line:

- **SFZ** (`sfz_flatten.rs`): flattened the way sfizz reads it — comments
  stripped, `#include` from the entry file's folder, `#define`/`$name` (a
  line may expand to 64 KiB, the whole file to 4 MiB), `default_path`
  folded into each sample, one header per line; an opcode name other than
  letters, digits and `_` refuses the file. Text that is not UTF-8 is read
  by its byte-order mark, else as Shift_JIS when it decodes cleanly into
  Japanese, else as windows-1252 (`text_encoding.rs`); `\` and the `¥` a
  Japanese system shows for it separate folders; the notes say which files
  were converted.
- **SFZ keyswitches** (`sfz_keyswitch.rs`): an instrument that
  switches regions with `sw_last` becomes one SFZ per keyswitch — its own
  regions and every region without a keyswitch — with all `sw_*` opcodes
  removed, so a played note never switches and notes in the keyswitch range
  play. `sw_last`/`sw_label` are inherited from `<global>`, `<master>` and
  `<group>`. A layer is named by its `sw_label` in the technique vocabulary
  (`converted.rs`: `Palm Mute` → `palm-mute`, `Long`/`Normal` → `sustain`,
  `sfz` → `sforzando`, `bartok` before `pizz`…); an unlabeled `sw_default`
  is `sustain`, a label naming no technique is left out with a note.
  `sw_default` (else the first named layer) is the default; one keyswitch
  alone plays unswitched. Layers without any default sound get the
  instrument's own sound as `sustain` (`pack_writer.rs`).
- **Key offsets and transposition**: the playable range and the
  keyswitch keys follow the `<control>` `note_offset` + 12 × `octave_offset`
  in force for each region, as sfizz plays them; a region over the whole
  keyboard (no key range, or 0..127 written out) stays the whole keyboard, as
  sfizz leaves it. The range covers the default sound and every articulation
  layer, so a note one technique records above the others plays where written. A library whose regions
  all `transpose` by the same amount would sound that far off the score
  (sfizz moves the pitch, not the keys): `sfz_pitch.rs` raises
  `note_offset` by it so each key sounds its written pitch, and the notes
  say so.
- **Decent Sampler** (`decent.rs`): groups and samples with note and
  velocity ranges, root (numbers, or names with C3 = 60), volume, tuning and
  pan summed over `<groups>`, `<group>` and `<sample>`, start and end, loops
  (`loopDuringRelease=false` → `loop_sustain`), ADSR, `ampVelTrack`,
  `pitchKeyTrack`, `seqMode` round robins (`seq_position`) and random
  (`lorand`/`hirand`), release/first/legato triggers with
  `releaseTriggerDecay`, `loCCN`/`onLoCCN` ranges, tag polyphony groups and
  `silencedByTags`. Keyswitches (`<midi><note>` bindings that enable groups
  or tags) become **articulation layers**: one SFZ per distinct set of
  playing groups, named from the groups' names and tags (`stacc` →
  `staccato`, `pizz` → `pizzicato`, `long` → `sustain`…); the set the preset
  starts in is the default. Effects, UI, modulators, envelope curves, loop
  crossfades and legato-interval conditions are not converted and are listed
  in the import's notes.
- **Bitwig multisample** (`multisample.rs`): zones with key and velocity
  ranges, root and key tracking, tune, gain, start/stop, loops and reverse;
  round-robin zones sharing a range take turns; layers play together.
- **DrumGizmo kits** (`drumgizmo.rs`): a folder with a kit XML
  (root `drumkit`, or the XML picked itself) becomes one drum kit generated
  inside the pack, like an unpacked archive. Each hit (`sample power` with
  one `audiofile channel file filechannel` per microphone) is mixed to a
  stereo 32-bit float WAV: close mics at 0 dB, overheads (`OH…`) at −2 dB,
  room (`Amb…`, `Room`) at −6 dB, a trailing `L`/`R` or `Left`/`Right`
  panned (constant power); the kit's `channelmap` names the microphone. At
  most 64 hits per instrument, spread over the powers, form up to eight
  velocity layers with random round robins (`lorand`/`hirand`) inside each
  (`amp_veltrack=30`: the hits carry the dynamics). Keys come from the
  folder's `midimap` XML, else the General MIDI note the instrument's name
  suggests (kick, snare, rim, hats open/closed/pedal, toms, ride and bell,
  crashes, china, splash…); the kit's `chokes` become SFZ `group`/`off_by`
  (else the open hat stops on every closed and pedal hat): the instruments
  that stop the same one share one SFZ group, since a region names one
  `off_by`; a choke the groups cannot express is listed in the notes
  (`drumgizmo_chokes.rs`). Kit and hit paths are normalized inside the kit
  folder (`Kick/../Samples/kick.wav`); one that leaves it leaves its
  instrument out with a note. The drum map then
  follows from the General MIDI notes; the notes report the microphone
  balance. Mixdowns are capped at 4 GiB.

Metadata (`metadata.rs`): the role from the words of the names, folders and
the library's tags (after `PluginRoleKeywords.ts`, plus instrument nouns),
tags, the playable range from the key map, and for a kit a drum map from the
sample names (`kick`, `snare`, `hat`…) filled with the General MIDI notes the
kit has. Each instrument (and articulation layer) is measured like the
factory packs (`nodaw_dsp::sampler::level::ReferenceLevel`, shared with
`pnpm content:report`), so it sits at the factory level; one that does not
load is left out with the reason.

## The pack

`pack.json` carries `origin: "user"`, an id starting with `user-`, the
`user-owned` license (allowed for user packs only; never published or
collected) and `library: { path, format }` — an absolute folder, or `library`
inside the pack for one unpacked from an archive. The library's files are listed
in `library.json` with their sizes; the pack's own files (generated SFZ,
`LIBRARY.txt`) are in `files`. An SF2 instrument's path is `library/<file>`.
The pack hash leaves the library folder out, so locating a moved library
keeps the projects that pin the pack.

The engine (`crates/dsp/src/sampler/pack_files.rs`, `PackLibrary`) plays a
user pack's SFZ through `sfizz_load_string` as if it lay in the library
folder, and only listed, regular, size-matching library files below that
folder (`scan_flat_sfz` finds every `sample=` sfizz could read and refuses a
line where it is not the single, last opcode); SF2 banks resolve the same
way, and the listing is parsed once per file version. Verify checks the
generated files by hash and the library files by presence and size: a moved
or deleted library shows as missing (`library.missing` on the summary,
**Locate…** on the pack card, `content.locate_library`).

## Projects

The project lock records a user pack with `origin: "user"`. On a computer
without it, a track plays the role default with a `missing-user-library`
warning, or its frozen stem: the Sound drawer's **Your library** card offers
**Locate library…** (or **Add library…**) and **Freeze track**
(`PluginTrackFreezer` renders sampler and SoundFont tracks too; the
fingerprint covers the track's score lines and the pack's hash — from the
project lock when the library is missing — so a freeze of another version of
the library stands in for nothing, `UserLibraryTrackResolver`). Collect
project freezes user-pack tracks like any non-redistributable pack.

## Agent

`find_sounds` ranks user libraries with the curated recordings (tier
`user`); `source=user` lists only them; the studio overview names them; an
instrument's description names its library.
