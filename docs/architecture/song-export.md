# Exporting songs

## At a glance

### Songs export

- Songs export: **Export songs** (in place under the Songs page header, from its button or a song's menu, never a dialog; `SongsExportProvider` keeps the panel and the run, `SongsExportPanel`) picks the folder first (`export.pick_folder`), compiles each chosen song fully mixed (`SongMixCompiler` over `MixedCompilation`, the bounded mix/clip waits shared with the music tools) and `export.songs` (`src-tauri/src/commands/songs_export.rs`) checks the packs (full hashes once, then `content::verified` while the files are unchanged), renders several songs side by side as cores and free memory allow (`SongsRun::workers`), writes `<nn> <song>.<mp3|wav|flac>` (`SongFileName`; tags and cover through `song_tags.rs`, below) with progress `export://songs-progress` and `export.cancel_songs`:
  - `match` loudness brings every song's loud sections (`loud_sections_lufs`: 90th percentile of 3 s short-term loudness) to the median song's through its master `loudnessGain` (before clip and limiter; re-rendered, ≤ 2 corrections, 0.3 LU tolerance).
- The MCP `export` tool's `mode: "song"` returns the whole active song as mastered (`export.render_song`: Ogg ≤ 10 min, WAV ≤ 16 MiB).

### Song metadata and covers

- Song metadata and covers: every song export (songs export, Song MP3, a track's Export…, MCP `export`/`export_to_project` song mode, DAWproject `metadata.xml`, the MIDI conductor's name and Copyright) carries the song's tags, resolved per field song → album (project) → the user's own authorship (Settings → Authorship, preference `authorship`; `SongCreditResolver`, `SongTagResolver`, `SongTagsBuilder`):
  - A project with authorship off writes no credit.
- `ProjectSong.metadata` (credits, genre, year, ISRC, comment, lyrics, cover, excluded) and `ProjectFile.metadata` (authorship, credits, album, genre, year, cover, excluded) are manifest `metadata` objects (`MetadataManifestCodec`, native `format/project/metadata.rs`; only set fields written; `SongMetadataRules` cleans and bounds them; a duplicate drops the ISRC):
  - A cover is a picture among the project files by id (removing the file takes it off, `SongMetadataEdits.forgetCover`).
- Edits are one Undo step (`SongMetadataService`, `songs` actions `metadata`/`album`):
  - The Songs page, edited in place, no dialogs (row covers; a row's edit button, its menu, the details panel and the song switcher open the song's **Details & cover** under its row, **Album & credits** opens under the page header — `SongMetadataProvider` holds what is edited and shows the Songs page, `SongMetadataEditor`, `AlbumMetadataEditor`, `MetadataEditorFrame`, `SongCoverPicker`; a picture dropped on a cover tile, `data-file-drop="cover"`, stays in the store until Save like a picked one; **Leave out** — `excluded` on a song or the album — keeps an inherited credit or, for a song, the album cover out while an empty field inherits) and the songs export panel show them.
- Natively `song_tags.rs` writes them into the encoded bytes with `lofty` (ID3v2.3 for MP3 and WAV's `ID3 ` chunk, RIFF INFO, Vorbis comments with FLAC `PICTURE`/Ogg `METADATA_BLOCK_PICTURE`):
  - `song_cover.rs` embeds the cover as a JPEG of at most 1400 px (`image`) and serves thumbnails (`covers.thumbnail`, `covers.pick`).
- LAME writes no tags (`Mp3Encoder::new()`).

A project holds several songs; **Export songs** writes the chosen ones (all
by default) into one folder in one step. It opens in place under the Songs
page's header, like the album's details — never as a dialog — from the
header's **Export songs** button or a song's menu (**Export…**, that song
ticked); the transport's Export menu writes only the open song
(`SongsExportProvider` in the app shell holds the open panel and the run, so
leaving the page while songs are written keeps their progress;
`SongsExportPanel`).

## Flow

1. The panel picks the songs, the format and the loudness rule.
2. `SongsExporter` (`src/Application/Songs/Models`) asks the native folder
   dialog first (`export.pick_folder`; the folder is registered with the path
   guard for the session), so nothing is computed for an export the user
   abandons.
3. Each chosen song is compiled **fully mixed** by `SongMixCompiler`: its own
   plugin freezes, the project's sounds and locks, every stem of its automatic
   mix and master measured and its take clips prepared (`MixedCompilation`,
   the bounded rounds the music tools use for `listen` and `export`). A song
   that is not loaded in the engine is mixed the same way as the active one;
   transient mute/solo of the board play no part.
4. `export.songs` (`src-tauri/src/commands/songs_export.rs`) checks the
   packs the songs play (`verify_plan_packs`: a full hash of every pack file
   the first time, then `content::verified` answers from the files' paths,
   lengths and modification times while none changed — the record is
   `content-verified.json` beside the content folder; before it every song
   hashed gigabytes of kits and pianos again, about half a minute each),
   renders the plans with the export factories at background priority,
   several songs side by side (below), matches the loudness (below), encodes
   and writes `<folder>/<nn> <song>.<ext>` (`SongFileName`: characters no
   file system takes become `-`), atomically.

Formats: **MP3** 320 kbps CBR (LAME, loaded at run time), **WAV** 24-bit and
**FLAC** 24-bit, each carrying the song's metadata and cover (next section).

Progress: the panel shows one bar — mixing here (per song), then
`export://songs-progress` per song and step (`render`, `match`, `write`,
`done`; `SongsExportProgressModel`). **Stop** aborts the mixing waits at
once — stem measurements included (`MixedCompilation` stops waiting; the
shared measurement runs on) — and checks again after every song's mix and
right before the native hand-off, so a Stop during the last song's mix never
starts the export. Every export carries a run id: `export.cancel_songs(run)`
stops that run at its next block (plugins included through
`nodaw_dsp::offline::cancel_scope`), also when it arrives before the native
side started it, and never another run. Files already written stay, nothing
further is written.

## Loudness: match the songs (default) or each as mastered

Every song is mastered on its own (`AutoMaster`): its loudness gain comes from
one measured window of the mix, so a song with a long quiet intro or
breakdown lands quieter than the others as a whole — measured 2–3 LU apart
across a 7-song project at one target (−12.3 … −15.4 LUFS integrated).
Integrated normalization of the files would not fix it: it would push those
songs' choruses louder than the others' to make up for their quiet parts.

**Match** compares what a listener compares between songs: the **loud
sections**. `loud_sections_lufs` (`crates/dsp/src/analysis/loudness.rs`) is
the 90th percentile of a song's 3 s short-term loudness (1 s hop, windows
above the −70 LUFS gate) — a chorus, not a single hit (as the plain
short-term maximum would be) and not the intro. The reference is the
**median** song's value, so the album stays where the songs' masters put
it. Each other song moves by the difference through its master's
`loudnessGain` stage, which sits before the soft clip and true-peak limiter:
a song brought up is limited like any mastered song and never clips. The song
is rendered again after the move; a song still more than 0.3 LU off gets one
more correction (at most 12 dB in all, and the stage's own −24..24 dB never
passed: a song the stage cannot bring close enough keeps its gap, and the
export warns with it). A song within 0.3 LU stays as rendered. Quiet sections
keep their distance to the song's own chorus.

Numbers (`songs_export_tests.rs`): three songs whose masters differ by 6 dB
are more than 5 LU apart as mastered; matched, their loud sections lie within
1 LU of each other, the median song unchanged and the others moved by more
than 1 dB each. Cost and memory (`songs_export_run.rs`): **each song as
mastered** renders and writes one song after another and keeps nothing;
**match** renders every song once to measure it, again after each
correction, and writes them — the rendered PCM it keeps across these passes
counts against one budget of 1.5 GiB (`Kept`), and a song outside it is
rendered again where it is needed (the tests run the same export with no
budget at all: same corrections, one more render per song). Songs render
side by side in windows (`SongsRun::workers`): one song's render waits block
by block on its heaviest track and runs its buses and master in series, so it
keeps about four cores busy (a 3 min, 13-track song: piano 23 s, drums 17 s,
buses and master 12 s of a 46 s render), and as many songs render at once as
a quarter of the cores and the free memory allow (1.5 GiB each, about 0.9 GB
measured at a render's peak, 1 GiB left free; at least one). Two 3 min songs
went from 177 s (57 s of pack hashing, two renders in series) to 76 s;
without a page file the free commit charge often allows only one.

**Each song as mastered** writes every song as its master leaves it.

## The MCP `export` tool

`export` with `mode: "song"` returns the whole active song as mastered
(`export.render_song`, `song_render_export.rs`): Ogg Vorbis up to 10 minutes
or 16-bit WAV up to 16 MiB, base64, checked before rendering. Sections stay
the default mode (a seamless loop, up to 4 MiB). An agent switches songs with
`songs` first. Writing songs into a folder the assistant names is covered in [assistant-file-access.md](assistant-file-access.md).

## Song metadata and covers

Every file a song leaves NoDAW as — the songs export, the transport's Song
MP3 and a track's Export…, the MCP `export`/`export_to_project` in song mode,
DAWproject `metadata.xml` and the MIDI conductor track — says who made it.

**Where the values come from.** Three levels, the nearer one winning per
field (`SongCreditResolver`, `SongTagResolver` in `src/Domain/Project/Models`):

1. the **song** (`ProjectSong.metadata`: artist, composer, lyricist,
   producer, copyright, genre, year, ISRC, comment, lyrics, its cover);
2. the **album** — the project (`ProjectFile.metadata`: album name, default
   the project's; album artist, label, website and the other credits; genre;
   year; the album cover every song without its own shows; and whether the
   songs are credited at all);
3. the **user's own authorship** (Settings → Authorship, preference
   `authorship`), which every project uses unless it sets its own values.

An empty field inherits; **Leave out** (the eye button beside an inherited
value, `excluded`) keeps that one value out instead — a song without a
lyricist although the album or the user has one, an album without the user's
label — and a song can leave the album's cover out ("No cover for this
song"). A value set at the same level takes the field in again. An album
with authorship **off** writes no credit at all (artist, album
artist, composer, lyricist, producer, copyright, label, website) — title,
album, numbers, BPM, key, lyrics and cover stay. The album artist falls back
to the album's artist (not a song's featured one). The copyright line is a
template: `{year}` and `{artist}` are filled per song (`© {year} {artist}` by
default), and a line naming an artist nobody set is left out. Year: song,
album, else the year of the export. Track `n/N` is the song's place in the
project; BPM and key (`TKEY`: `F#m`, `Bb`) come from the score header.

**Covers** are pictures among the project's files (PNG, JPEG, WebP; the
`cover` fields hold a file id), so they travel in the `.nodaw` like any
project file and the assistant can read them; removing the file takes the
cover off in the same Undo step. The project keeps the original (a
distributor wants 3000 × 3000); each exported file embeds it as a JPEG of at
most 1400 px on white (`song_cover.rs`; a small JPEG goes in as it is). The
editors say whether a cover is square and large enough. The editors open in
place on the Songs page — a song's **Details & cover** under its row (the row's
edit button, its menu, the details panel or the song switcher), the album's
**Album & credits** under the page header — never as a dialog. A picture
picked in an editor (`covers.pick`) or dropped on a cover tile (`data-file-drop="cover"`,
`SongMetadataService.importDroppedCover`) is in the native store only until
Save, which adds it to the project and sets the cover as one Undo step;
Cancel leaves the project as it was.

**What each format gets** (`src-tauri/src/commands/song_tags.rs`, written
into the encoded bytes by `lofty`, field names as MusicBrainz Picard maps
them):

| Field                    | MP3 (ID3v2.3)            | FLAC / Ogg (Vorbis comments)                    | WAV                                        |
| ------------------------ | ------------------------ | ----------------------------------------------- | ------------------------------------------ |
| Title, artist, album     | `TIT2`, `TPE1`, `TALB`   | `TITLE`, `ARTIST`, `ALBUM`                      | INFO `INAM`, `IART`, `IPRD` + `ID3 ` chunk |
| Album artist             | `TPE2`                   | `ALBUMARTIST`                                   | `ID3 `                                     |
| Composer, lyricist       | `TCOM`, `TEXT`           | `COMPOSER`, `LYRICIST`                          | INFO `IMUS`; `ID3 `                        |
| Producer                 | `TIPL` producer          | `PRODUCER`                                      | INFO `IPRO`; `ID3 `                        |
| Copyright, label         | `TCOP`, `TPUB`           | `COPYRIGHT`, `LABEL`                            | INFO `ICOP`; `ID3 `                        |
| ISRC, genre, date        | `TSRC`, `TCON`, `TYER`   | `ISRC`, `GENRE`, `DATE`                         | INFO `IGNR`, `ICRD`; `ID3 `                |
| Track n/N                | `TRCK`                   | `TRACKNUMBER`, `TRACKTOTAL`                     | INFO `IPRT`; `ID3 `                        |
| BPM, key                 | `TBPM`, `TKEY`           | `BPM`, `KEY`                                    | `ID3 `                                     |
| Comment, lyrics, website | `COMM`, `USLT`, `WOAR`   | `COMMENT`, `LYRICS`, `WEBSITE`                  | INFO `ICMT`; `ID3 `                        |
| Pack credits             | `COMM` "Content credits" | `DESCRIPTION`                                   | after the comment in `ICMT`                |
| Cover                    | `APIC` front cover       | FLAC `PICTURE` block / `METADATA_BLOCK_PICTURE` | `ID3 ` `APIC`                              |

ID3v2.3, not 2.4: Windows Explorer and many phones and car players still
miss v2.4 covers. WAV has no standard cover; the `ID3 ` chunk is what
foobar2000, MusicBee and Explorer read (iTunes reads no WAV tags). The
encoder field says NoDAW. The native side refuses a malformed date, ISRC
(`CC-XXX-YY-NNNNN`), BPM or an oversized field before anything renders.

AI disclosure (Spotify's and Apple's 2026 credits) travels as distributor
metadata (DDEX), not in the file, so NoDAW writes none.

**The agent** sets a song's metadata with `songs` action `metadata` and the
album's with action `album` (one Undo step each; `songs list` shows what is
set); it is told to set only what the user gives it and never to invent
credits or ISRCs.
