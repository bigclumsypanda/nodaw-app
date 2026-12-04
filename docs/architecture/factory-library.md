# Factory library review

The review of the built-in presets, their chains,
the role defaults, the sound search, the style cards and their templates,
reviewed on the engines, effects and content NoDAW ships. Decisions
are made by measurement; a maintainer's ear can still overrule any single sound.

## The preset review

`pnpm bench:presets --label <name> [--rank-only]`

1. `tests/Support/PresetReview.test.ts` writes one short score per built-in
   preset (no pack needed, not a one-shot): four bars over I | vi | IV | V at
   100 BPM, the role's phrase from `tests/Support/Bench/Config/PresetReviewConfig.ts`
   (chords for pads and keys, a melody for leads, a line for basses, an arp,
   a groove for kits, two sustained hits for effects).
2. The sound benchmark (`pnpm bench:sound`) renders them through the real
   chain with the automatic mix and master.
3. The perception pack scores every render: Audiobox Aesthetics (production
   quality PQ, enjoyment CE, usefulness CU) and LAION-CLAP similarity of the
   render to its own one-line description among all descriptions (the fit,
   and its rank: 1 means its own description fits best).
4. Score = mean of standardized PQ, CE and CU + 0.5 × standardized fit; the
   ranking per role is written to `reference-runs/preset-review-<label>/ranking.md`.

The runs behind the decisions below are `before` (the library as it was),
`chains` (after the cull, every candidate chain on) and `after` (the kept
chains and the additions).

## Cull: the weakest fifth

25 of 139 reviewed presets were deleted outright (data, calibration rows,
fixtures; no aliases), chosen from the bottom of each role and among
duplicates of a better preset. Role defaults, utilities (sub bass, vinyl
crackle, noise sweep) and every drum kit (each a genre) were kept.

| Role | Deleted (rank in role, `before`)                                                                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| bass | `synth/house-bass` (16/16), `synth/sub-pluck` (15), `wavetable/digital-bass` (14)                                                                                                                                                                                                                       |
| fx   | `plaits/noise-fx` (14/14), `plaits/particle-fx` (13), `wavetable/shimmer-fx` (9)                                                                                                                                                                                                                        |
| keys | `wavetable/table-pluck` (45/45), `synth/celesta` (44), `plaits/modal-bell` (43), `synth/kalimba` (41, third kalimba), `elements/struck-metal` (40), `synth/harpsichord` (39, second harpsichord), `fm/perc-organ` (37), `rings/fm-bell` (33, description fit 98th), `synth/marimba` (13, third marimba) |
| lead | `elements/breathy-flute` (25/25), `plaits/waveshaper-lead` (24), `synth/solo-strings` (23), `synth/flute-lead` (22), `plaits/wave-terrain` (21)                                                                                                                                                         |
| pad  | `plaits/swarm-pad` (29/29), `synth/drone-layer` (28), `plaits/speech-pad` (27), `plaits/grain-texture` (26), `elements/glass-harmonica` (25)                                                                                                                                                            |

`fm/tine-keys` scored low as well but stays: it is the classic FM electric
piano of synthwave and city pop.

## Preset-level chains

Presets may name an instrument chain (`SoundPresetChainsData.ts`), so they
sound finished in isolation; a track's `chain=` overrides it and `chain=none`
removes it. Four chains were added for synths (`InstrumentChainsConfig.ts`,
loudness-neutral by `crates/dsp/tests/instrument_chains.rs`):

- `pad-lush`: a wide three-voice chorus, tape and tube warmth (+2.6 dB makeup);
- `pluck-room`: a short small-room reverb insert (+2 dB makeup);
- `lead-delay`: tube drive and a tempo-synced dotted-eighth ping-pong delay;
- `synth-bass`: glue compression and tube warmth.

Every candidate preset was rendered with its chain (run `chains`) and the
chain kept only where mean PQ/CE/CU rose and the description fit did not
drop: 7 pads keep `pad-lush`, 6 plucks and bells `pluck-room`, the FM and
wavetable leads `lead-delay` (it hurt the VA leads), and only the Plaits VA
bass `synth-bass` (it hurt every other bass).

## Additions

13 presets were written on the new engines; the 9 that scored within 0.15 of
their role's median or better stayed (run `after`):

| Preset                                  | Role rank (`after`) |
| --------------------------------------- | ------------------- |
| `rings/pizz-bass` (removed later)       | bass 1/16           |
| `synth/delay-pluck` (with `pluck-room`) | arp 2/3             |
| `fm/soft-pad`                           | pad 5/29            |
| `synth/lush-strings` (with `pad-lush`)  | pad 6/29            |
| `rings/singing-bowl` (removed later)    | pad 9/29            |
| `synth/poly-brass`                      | keys 11/40          |
| `fm/synth-brass`                        | keys 20/40          |
| `fm/lately-bass` (with `synth-bass`)    | bass 9/16           |
| `rings/hang-drum`                       | keys 22/40          |

Dropped after rendering: `elements/bowed-cello`, `fm/crystal-bells`,
`elements/reed-drone`, `synth/tape-pad`. With the culls the built-in library
has 130 sounds (123 reviewed plus 7 one-shots); with the curated recorded
instruments of the content packs that is about 235 curated sounds, before
General MIDI and the SFX library.

## Presets removed after listening

A listening pass over every built-in preset in a 52-song test project
overruled the measurements: the sounds below were deleted (data, calibration
rows, chains, fixtures, style-card and reference-song uses; no aliases).
Recorded kits, recordings, General MIDI and the user's own libraries and
plugins cover these roles instead.

| Family                    | Deleted                                                                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| drum synth                | `drum/kit-acoustic`, `drum/kit-brush-hard`, `drum/kit-lofi`, `drum/kit-808`, `drum/kit-909`, `drum/kit-techno`, `drum/kit-minimal`                                 |
| rendered kits             | the `nodaw-kits` pack (trap and pop kits rendered from the drum synth) and its `nodaw-rendered` source; an older install is removed by the app (`WITHDRAWN_PACKS`) |
| modal resonator (Rings)   | `rings/glass-pad`, `rings/glass-bells`, `rings/singing-bowl`, `rings/tubular-bell`, `rings/metal-hits`, `rings/kalimba`, `rings/pizz-bass`                         |
| modal voice (Elements)    | `elements/bowed-string`, `elements/bowed-bass`, `elements/drone`, `elements/gut-pluck`, `elements/pan-pipe`, `elements/blown-bottle`                               |
| macro oscillator (Plaits) | `plaits/chord-stab`, `plaits/additive-bell`, `plaits/string-machine`, `plaits/chiptune-lead`                                                                       |
| NoDAW synth               | `synth/vocal-lead`, `synth/impact`, `synth/bell-pluck`, `synth/brass-lead`                                                                                         |
| waveguide                 | `waveguide/clarinet`, and with it the `waveguide` instrument kind and its Faust probe                                                                              |
| effects and SFX           | `fx/siren`, the `sfx/footstep` recipe (the SFX library's recorded footsteps stay)                                                                                  |

## Role defaults

The sound a role plays when the score names none is the best general-purpose
preset of the role. The arp default moved to `synth/delay-pluck` (2/3 among
arps; was `synth/bell-pluck`, 28/40 among keys). The bass stays
`synth/sub-bass` although it ranks 15/16: it is the neutral foundation under
any style, the perceptual model under-rates a pure sine sub (it has no
overtones to judge), and the static master gain is calibrated on it — with
`synth/pluck-bass` as the default the P-4 example's loop export fell 0.85 LU
below its window, and raising the master gain instead pushed the single-note
level renders of many presets past −2 dBTP. Pad (`synth/warm-pad`, 7/29),
keys (`synth/e-piano`, 3/40), lead (`synth/saw-lead`, 4/20) and fx
(`synth/riser`) stay; genre-specific sounds that rank higher (the acid bass,
the shimmer pad) remain picks, not defaults. Installed recordings still come
first for keys, bass and drums; the drums
default without a recorded kit is `drum/kit-trap`, the one synth kit left.

## Drum synth

The `drum` kind plays Mutable Instruments Plaits' drum models (MIT, vendored
in `vendor/mi-plaits-dsp`): the 808's resonant analog kick and snare or the
909's synthetic ones (`kick.model`/`snare.model`: `analog`, the default, or
`synthetic`),
toms on the 808 kick circuit tuned up, hats on Plaits' six-oscillator hi-hat
with the 808's swing VCA, cymbals on its ring-modulated one with a single
long envelope. The clap (four bursts at the pad's level and velocity, then a
tail) and the FM perc are NoDAW's own (`crates/dsp/src/drums/hand.rs`).
Hits start on a 16-frame grid, so the output is block-size invariant; a
choked open hat fades over 6 ms; voices that stay below −100 dB for a
quarter second stop rendering. The pad parameters (seconds, hertz) map onto
the models' controls through their own time constants, and each model's
output is scaled so `levelDb` is the pad's peak.

The drum models fix five faults that made earlier kits sound broken: the clap's
later bursts jumped to full scale whatever the level, the hats and cymbals
were six aliasing square waves behind one high-pass, the snare's tone and
noise shared one envelope without a pitch drop, the kick was a bare sine
through a hard tanh with a white-noise click, and retrigger and choke cut
voices dead. On top of that `preset_levels` measured the kits on the
melodic phrase, which lands on their quiet perc pad: the calibration lifted
every kit by 18–22 dB and drove the kick and snare that much too hot into the
role chain. The kits are now measured on a groove (kick, snare, hats) and sit
at the drums target with +1.8…+10.1 dB.

The synth kits are stand-ins (`fallback` presets): a score or a one-shot
kit's `fillKit` still plays them, but search, shelves, the Sound picker and
`find_sounds` leave them out while a recorded kit is installed, a drums part
without `sound=` plays the first installed recorded kit (Naked Drums,
Karoryfer, Big Rusty, Virtuosity, the uzu electro kit, then the Sonic Pi house kit), and
`make_template` puts the best recorded kit in place of a style card's synth
kit. Only with no recorded kit installed do the synth kits stay offered.

## Search

`find_sounds` ordering (`SoundSearchRanker`, words in `SoundSearchConfig.ts`),
reviewed with realistic queries against the installed library
(`NODAW_SEARCH_REVIEW=1 pnpm exec vitest run tests/Support/SoundSearchReview.test.ts`,
the queries and their expected leaders in
`tests/Support/Bench/Config/SoundSearchReviewConfig.ts`):

1. what the sound is: the query's instrument nouns among the preset's id
   words and whole tags (a `bass-guitar` tag is a bass, `cowbell` is not a
   bell), so "dry funk guitar" finds guitars and "soft flute" flutes; a
   two-word instrument name is one noun (`SOUND_SEARCH_COMPOUNDS`: "hang
   drum" is a handpan, "steel drum" a steelpan), so "steel hang drum" finds
   `rings/hang-drum` and not the drum kits;
2. the role the query names ("glassy pad" finds pads first);
3. for an effect request (an SFX word such as click, impact, laser, whoosh)
   the effects family — one-shots and `fx` presets — before instruments
   ("short ui click": the click sounds, not a bass whose description mentions
   a click; "cinematic impact": the impacts, not the cello); otherwise
   one-shot effects after instruments;
4. for an acoustic request, recordings, modeled presets, General MIDI and
   synths in that order ("church organ": the recorded organs before the GM
   one); for an electronic request (analog, 808, acid, chiptune, sub…) synths
   first and General MIDI last ("warm analog bass", "deep sub bass");
5. the number of matching words (a plural also matches its singular:
   "footsteps"), first when the query names no instrument.

`tests/Application/Audio/Models/SoundSearchRanker.test.ts` keeps the rules.

## Style cards and templates

Every card's template now writes starter clips for each track and a reverb
space (`StyleCardTemplate.clips`/`reverb`, `master reverb=`), so
`make_template` plays untouched; tracks may name a chain (lo-fi keys:
`synth/wurli` with `tape-keys`). Cards that named deleted presets were moved
to the nearest kept one, and the review's picks replaced weak sounds (menu
keys `synth/e-piano`). The
`ui-sfx-set` card had two chords in one-bar sections; fixed.
`tests/Support/StyleCardTemplates.test.ts` compiles every template without
a diagnostic or a substitution and requires a clip on every track; with
`NODAW_TEMPLATES_OUT` it writes them for `pnpm bench:sound --label templates
--sources <dir>` (all 18 render, no warnings).
