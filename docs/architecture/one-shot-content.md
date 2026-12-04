# One-shot content: sampled kits and the SFX library

NoDAW plays recorded one-shots: electronic drum kits built from single
hits, and a recorded SFX library. Both are played by the existing samplers;
the engine gained a mixed kit, a recorded patch source and pack files held in
memory for the web build.

## What existed before

- Electronic drums were synthesized only (the `drum` models).
- SFX were synthesized only (ZzFX and patch recipes).
- Nothing played a single WAV without an SFZ written for it.
- The web build (`dev:web`) played only SoundFont banks; SFZ packs compiled
  as missing.
- One track played one instrument, so a kit could not mix sampled and
  synthesized lanes. Pads should map to synth or samples.

## Format

### Kits

A one-shot kit is declared in `scripts/content/catalog/oneshots.mjs`. Each
lane (`k`, `s`, `h`, `o`, `t1`, …) lists:

- its files, played as round robins;
- optionally `gainDb`, `tune` (cents), `chokedBy` (the lanes that choke it)
  and `maxSeconds`.

The build trims and normalizes every hit, then writes:

- the SFZ behind the kit, using `<region>` lines only so the own SFZ subset
  can play it too;
- one key per lane on its General MIDI note;
- `seq_length`/`seq_position` for round robins;
- `group`/`off_by` for chokes;
- a drum map.

**Fill kit.** A kit names a `fillKit`, a built-in synth kit. The compiler
then plays the pack instrument as a `kit`:

- the recorded lanes play through the sampler;
- every other lane plays the synth models (Plaits' drum models);
- the samples' measured level is set relative to the synth kit's calibrated
  level, and the level macro moves both halves together.

A sampled house kit therefore still has toms and cymbals.

### Library sounds

Each library sound is one SFZ (`pitch_keytrack=0`: every key plays the
recorded pitch) plus manifest fields:

- `sample`: the one WAV;
- `category`;
- `portable`.

The score names it `sfx/lib/<category>/<name>`. In its pack it is
`<pack>/<category>-<name>`; `SfxLibraryConfig.ts` maps each category to its
pack, and a test pins that mapping to the catalog.

### Manifest changes

- Instruments: `portable` (the SFZ stays inside the own subset), `fillKit`,
  `sample` and `category`.
- Files: per-file `source` and `license`, used where a pack mixes
  recordings from different authors.

`src-tauri/src/content/manifest/sources.rs` validates all of them.

## Sources and licenses

| Source                                    | License                        | How it is pinned                                                                                                              | Notes                                                                                                                                                                          |
| ----------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Sonic Pi samples (`sonic-pi`)             | CC0                            | 47 files plus the README, each pinned by sha256 at commit `7ec6e5d`; the repository is 467 MB, so files are pinned one by one | The README traces every file to freesound.org; each pack file records its freesound page (`source`, `license`), and `CREDITS.txt` lists them                                   |
| Tidal Cycles uzu drum kit (`uzu-drumkit`) | Unlicense                      | The repository archive pinned by commit `2f3e05c` and sha256                                                                  | Hits made for the kit by Mot4i (analog processed) and Switch Angel (synthesized, LA-2A style compression); Unlicense is on the content allowlist as a public-domain dedication |
| Kenney audio packs (`kenney-sfx`)         | CC0 (each zip's `License.txt`) | Seven zips: Interface Sounds, UI Audio, Digital Audio, Impact Sounds, RPG Audio, Casino Audio, Sci-Fi Sounds                  | —                                                                                                                                                                              |

Public-domain dumps of classic drum machines were left out: their provenance
is asserted, not proven.

## Packs

| Pack            | Contents                                                          | Size   |
| --------------- | ----------------------------------------------------------------- | ------ |
| `sonic-pi-kits` | house, techno, lo-fi, drum and bass and electro kits (47 hits)    | 4.7 MB |
| `uzu-kits`      | electro and boom kits, every lane recorded, no fill kit (20 hits) | 1.8 MB |
| `sfx-ui`        | interface, ui, retro (213 sounds)                                 | 11 MB  |
| `sfx-impacts`   | impact, footstep (130 sounds)                                     | 5.4 MB |
| `sfx-foley`     | foley, casino (105 sounds)                                        | 12 MB  |
| `sfx-scifi`     | scifi (73 sounds)                                                 | 19 MB  |

**Library naming.** The 521 library sounds are named from the upstream file
names. Every file group has a hand-written description, and a file whose
group is not listed fails the build. A pack holds at most 256 instruments,
which is why the library is split by category.

**Preparation.** `oneshot_prepare` (a `crates/dsp` example run by the build)
prepares every file:

- decodes WAV, FLAC or Ogg Vorbis, or renders the hit;
- trims 50 dB under the peak with 1 ms of lead-in, and 60 dB under the peak
  at the tail with a 5 ms fade;
- normalizes the peak to −1 dBFS;
- writes 48 kHz WAV: 24-bit for kits, 16-bit for the library (its sources
  are Vorbis);
- writes channels that match as mono.

Library sounds louder than −20 dBFS RMS are turned down to it.

## Levels

Kits are leveled by `content_preset_levels`, in the same windows as the
recorded acoustic kits:

- kick and snare in the drums window;
- hats 0–15 dB under the backbeat;
- an accented groove at least 1 dB under full scale.

Because every hit is normalized, kick and snare land together. Where long
kicks pile up in the accented groove (techno's longer kicks, the boom kit's 2 s sub kick),
that groove sets the kit level instead.

| Kit                     | Gain | Kick/snare | Hat   | Accented groove |
| ----------------------- | ---- | ---------- | ----- | --------------- |
| `sonic-pi-kits/house`   | 23.2 | −5.5       | −8.5  | −1.5            |
| `sonic-pi-kits/techno`  | 20.2 | −8.5       | −11.5 | −1.5            |
| `sonic-pi-kits/lofi`    | 24.2 | −4.5       | −6.5  | −1.9            |
| `sonic-pi-kits/dnb`     | 24.2 | −4.5       | −7.5  | −1.9            |
| `sonic-pi-kits/electro` | 24.2 | −4.5       | −8.5  | −1.7            |
| `uzu-kits/electro`      | 24.2 | −4.5       | −7.5  | −1.9            |
| `uzu-kits/boom`         | 20.0 | −8.7       | −11.7 | −2.6            |

Gains are in dB; kick/snare, hat and groove peaks are in dBFS.

## Engine

- **`kit` kind** (`crates/dsp/src/drums/kit.rs`): the drum models plus a
  sampler, with notes routed by pitch. It renders in spans between events,
  so it allocates nothing.
- **Patch `sample` source**: plays one pack WAV from `startS`, `tuneCents`
  away from its pitch, optionally key-tracked from C4, summed to mono. It
  follows `-> pitch` modulation. The compiler resolves `sound=sfx/lib/…` to
  the pack WAV and pins the pack (`SampleSourceResolver`). A sound that is
  not installed is dropped with a warning; a recipe left without a source
  falls back.
- **`PackFileLibrary`**: SFZ texts and decoded WAVs registered in memory.
  - The web worklet registers every file a plan's portable instruments use
    (`engine_register_pack_file`, `WebPackFileLoader`) before the plan
    loads.
  - In builds without sfizz, the `sfizz` kind plays through the own subset.
  - Registered paths play through the own subset on every target, so
    native/wasm parity holds: the parity fixture has a sampled kit and a
    `sample` patch.
- **Own subset**: gained `pitch_keytrack`.

## SFX variants from the library

**Recipe.** `make_sfx` (and the Effects page) accepts `sfx/lib/<category>/<name>`
as a base. The base becomes a `sample` recipe with this variation chain
(`SfxLibraryRecipeConfig.ts`):

- pitch ±50 cents;
- start offset under 1 ms;
- level ±0.4 dB;
- low-pass 10–18 kHz;
- body level 0.88–1.

The envelope's attack stays near-instant and fixed, and the start offset
stays under the 1 ms lead-in, because a recorded transient's peak moves
with either.

**Level matching.** `one_shots::library_variants_are_level_matched_and_distinct`
renders six variants on a generated hit and on eight installed library
sounds (two per pack). Variants stay within the ±2 dB rule of the SFX sets,
measured as event-window RMS and peak spread:

- worst RMS spread: 1.8 dB;
- worst peak spread: 1.5 dB.

## UI and tools

- **`find_sounds role=fx`** returns the library recordings, marked
  `oneShot`.
- **Effects page** (rail → Effects) lists the installed library under
  Ready-made, after the built-in one-shots, with the page's filter. A
  recording auditions its variants like any effect; **Add to song** copies
  it as a project sound (`lib-<category>-<name>`) that varies it and adds a
  track that plays the chosen variant. Without a pack the section offers
  the packs on the Content page.
- **Sound drawer** search already covered every installed preset.

## Reference songs

Benchmark label `content-oneshots`. Changes are against `review-1`.

| Song                     | Change                                                                             | LUFS                                    | LRA           | Spectrum                     |
| ------------------------ | ---------------------------------------------------------------------------------- | --------------------------------------- | ------------- | ---------------------------- |
| house                    | Plays `sfz/sonic-pi-kits/house`                                                    | −14.4 (was −14.0)                       | 4.7 (was 3.4) | —                            |
| chiptune (the game loop) | Plays `sfz/sonic-pi-kits/electro` and a recorded `sfx/lib/retro/power-up-3` into B | −17.4 (unchanged; its profile's target) | —             | Highs +3.2 dB (sampled hats) |

There were no listening checks.
