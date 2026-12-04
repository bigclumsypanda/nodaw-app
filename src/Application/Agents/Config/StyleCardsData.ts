import type { StyleCard } from "../Interfaces/StyleCard";
import { StyleCardTemplateParts } from "../Models/StyleCardTemplateParts";
import { BAND_STYLE_CARDS } from "./StyleCardsBandData";
import { GAME_STYLE_CARDS } from "./StyleCardsGameData";

const header = StyleCardTemplateParts.header;
const track = StyleCardTemplateParts.track;

const SONG_STYLE_CARDS: readonly StyleCard[] = [
  {
    id: "lo-fi-hip-hop",
    name: "Lo-fi Hip Hop",
    description: "Dusty, swung chill beats with jazzy seventh chords and tape-soft highs.",
    body: `## Tempo & feel

- Feel: feel=laidback feel.amount=0.7 in the song header — drag the whole band a little behind the beat. A clip's own feel= wins.
- Set tempo 70–90 BPM in 4/4. Swing the 16ths 0.55–0.65 and keep humanize 0.25–0.4.
- Play a half-time backbeat: kick on 1 and the "and" of 3, snare on 3, hats sparse and uneven.
- Leave rests; the groove should drag slightly, never rush.

## Harmony

- Use Aeolian, Dorian or major with a borrowed bVII. Prefer 7th and 9th chords over triads.
- Loop i7–iv7–bVII–bIII, ii7–V7–Imaj7 or Imaj7–vi7–ii7–V7; keep voicings close and low.
- Hold one shared tone between changes and move the inner voices by step.
- Add a chromatic passing chord only when the loop repeats four times or more.

## Form

- Build a 32-bar loop: intro 4, A 8, B 8, A' 8, outro 4.
- Write one 8-bar chord loop, then vary the melody, filter and drum fills per pass; do not rewrite the harmony.

## Roles & sounds

- drums: a recorded vintage kit when installed (sfz/big-rusty-drums/kit or sfz/sonic-pi-kits/lofi), else another recorded kit; reserve harder kits for intensity layers. Add ghost=0.3 for the lazy snare chatter and a sparse fill=last at the loop turn.
- bass: fm/wood-bass or a round sub role under the kick, long notes with a little glide.
- keys: sfz/sullivan-epianos/wurlitzer with chain=tape-keys, sfz/osiris-piano/warm or sfz/headroom-piano/intimate when installed, else synth/wurli or fm/e-piano with chain=tape-keys for the chords; sfz/vcsl-mallets/vibraphone or sfz/vcsl-mallets/kalimba for sparse hooks.
- lead (optional): a breathy sfz/ixox-flute/flute or sfz/mtg-sax/tenor phrase every few bars, slurred with \`~\`.
- pad: synth/warm-pad low in the mix, or nothing when the keys carry the bed.
- fx: fx/vinyl-crackle as a quiet bed, never above the hats.

## Mix

- Roll off above 10–12 kHz and below 35 Hz; keep the bass mono.
- Sit the pad 3–6 dB under the keys and duck it under the kick when the low end crowds.
- Give the keys a little space, the drums almost none; keep the whole mix modest in level.

## Pitfalls

- Do not quantize everything hard; keep humanize and vary velocities.
- Do not stack bright presets; the style needs muffled highs and soft transients.
- Do not run busy 16th hats and chord stabs at once.
- Do not let the vinyl bed become a foreground element.
- Do not resolve every phrase; let the loop turn over.
`,
    template: {
      mixProfile: "lofi",
      reverb: "room-warm",
      clips: [
        'drums A,B "k . . s . . k . | . k . s . . . ." hats="x*8" humanize=0.3',
        'bass A,B line oct=-1 vel=80 humanize=0.2 "c1 . . c1 . c5 . . | c1 . . . c3 . c5 ."',
        'keys intro,A,B,outro chord voicing=drop2 vel=60 humanize=0.3 "1 - - . . 1 - . | . . 1 - - - . ."',
        'fx intro,A,B,outro line vel=50 "1 - - - - - - -"',
      ],
      ...header(78, "D:dorian", { name: "laidback", amount: 0.7 }, 0.6),
      form: ["intro:4", "A:8", "B:8", "A:8", "outro:4"],
      chords: { intro: "i7", A: "i7 | iv7 | bVII | bIII", B: "bIII | bVII | iv7 | i7", outro: "i7" },
      tracks: [track("drums", "drums", "drum/kit-trap"), track("bass", "bass", "synth/sub-bass"), track("keys", "keys", "synth/wurli", "tape-keys"), track("fx", "fx", "fx/vinyl-crackle")],
    },
  },

  {
    id: "synthwave",
    name: "Synthwave",
    description: "Neon retro-future: driving pulse bass, gated drums and wide 80s leads.",
    body: `## Tempo & feel

- Feel: feel=straight feel.amount=0.5 in the song header — a tight grid with metric accents; machines do not swing. A clip's own feel= wins.
- Set tempo 100–118 BPM in 4/4; keep the grid straight and the 16ths even.
- Drive with a constant eighth-note pulse; add a 6/8 or half-time section only as a bridge.
- Let the drums hit hard and early; no swing, no humanize above 0.15.

## Harmony

- Stay in Aeolian or Phrygian; minor keys carry the genre.
- Loop i–VI–III–VII, i–iv–VI–V or i–bVII–bVI–V with sustained triads and add9 shapes.
- Use power fifths in the bass and open the pads into sus2/sus4 voicings.
- Save one chromatic lift (bVI to bVII to i) for the final chorus.

## Form

- Plan 64 bars: intro 8, A 16, B 16, A' 16, outro 8.
- Introduce one element per section: arp, then lead, then counter-melody; keep the drums and bass constant.
- End sections with a snare fill (fill=last fill.style=snare) or a filtered noise sweep, not with silence.

## Roles & sounds

- bass: fm/punch-bass or synth/acid-bass on eighths with short gaps.
- drums: a sampled electro kit when installed (sfz/uzu-kits/electro, sfz/sonic-pi-kits/electro or sfz/sonic-pi-kits/house) for punchy kicks, crisp claps and open hats.
- keys: fm/tine-keys or fm/glass-keys for 80s chord stabs; fm/brass-horn for the big chorus hits.
- pad: synth/shimmer-pad wide behind the chords; double with a warm pad when it thins out.
- lead: synth/retro-lead for the hook, wide unison and light glide.
- fx: fx/noise-sweep into each transition.

## Mix

- Keep the bass mono and firm at 60–120 Hz; sidechain pads and leads lightly to the kick.
- Widen pads and leads, keep drums and bass centered; use long reverb on the lead only.
- Bright top end is expected: open the pads above 8 kHz but tame the hats if they sizzle.

## Pitfalls

- Do not swing the beat; the pulse must stay mechanical.
- Do not leave the kick and bass fighting; carve one side of 80–150 Hz.
- Do not let every section run the same 16-bar loop; change one layer per section.
- Do not over-reverb the drums; the gated snare is short.
- Do not write busy jazz voicings; triads and add9 shapes read better.
`,
    template: {
      mixProfile: "electronic",
      reverb: "chorus-hall",
      clips: [
        'drums A,B "k . s . k . s . | k . s . k k s ." hats="x*8"',
        'bass A,B line oct=-1 vel=82 "c1 c1 c1 c1 c1 c1 c1 c1"',
        'pad intro,A,B,outro chord voicing=spread vel=62 "1 - - - - - - -"',
        'lead B melody vel=78 "5 . . 3 . . 1 . | 2 - - - . . . . | 5 . . 6 . . 5 . | 3 - - - . . . ."',
      ],
      ...header(110, "F:minor", { name: "straight", amount: 0.5 }),
      form: ["intro:8", "A:16", "B:16", "A:16", "outro:8"],
      chords: { intro: "i", A: "i | VI | III | VII", B: "i | iv | VI | V", outro: "i" },
      tracks: [track("bass", "bass", "fm/punch-bass"), track("drums", "drums", "drum/kit-trap"), track("pad", "pad", "synth/shimmer-pad"), track("lead", "lead", "synth/retro-lead")],
    },
  },

  {
    id: "ambient",
    name: "Ambient",
    description: "Slow evolving textures and modal beds for calm, spacious listening.",
    body: `## Tempo & feel

- Feel: feel=off in the song header — no groove template; let long notes float. A clip's own feel= wins.
- Work at 50–80 BPM in 4/4, or leave tempo implied by long tones; no swing.
- Change harmony every 4–8 bars and let each change arrive late.
- Treat silence and near-silence as material; density stays low for long stretches.

## Harmony

- Use modal centers: Dorian, Lydian, Mixolydian or Aeolian with no functional cadence.
- Stack sus2, sus4, add9 and quartal voicings; avoid dominant tension.
- Move the root by step or by thirds; repeat a pedal tone under the changes.
- Introduce a single chromatic color tone and let it ring rather than resolve it.

## Form

- Plan long sections: A 16, B 16, C 16, A' 16; total 64–96 bars.
- Let sections crossfade: overlap the tail of one pad with the attack of the next.
- Place one event per 8 bars (a bell, a texture shift) so the piece evolves without a beat.

## Roles & sounds

- pad: synth/glass-pad as the main bed; wavetable/digital-drone for the low slow layer.
- texture: wavetable/glass-pad or rings/sitar-drone, scattered quietly across the stereo field.
- keys: fm/glass-bell or synth/music-box for sparse, high events that mark time; synth/glass-pad for a ringing glass bed.
- fx: synth/wind-fx as a noise bed; keep it below the pads.
- drums: usually none; add soft percussion only if the brief asks for motion.

## Mix

- Use long reverb (4–8 s) and long delays; keep the mix dark above 8–10 kHz.
- Pan layers wide and leave the center for the lowest pad; avoid busy low mids.
- Keep levels 6–10 dB below pop norms and let dynamics breathe; no limiter pumping.

## Pitfalls

- Do not fill the space with arpeggios; that breaks the style.
- Do not resolve chords; unresolved color is the point.
- Do not use short percussive attacks everywhere; vary envelope times.
- Do not let reverb wash out the low end; high-pass the sends.
- Do not change too much at once; one new element per section is enough.
`,
    template: {
      mixProfile: "ambient",
      reverb: "galactic",
      clips: [
        'pad A,B,C chord voicing=spread vel=58 "1 - - - - - - -"',
        'texture B,C chord voicing=drop2 oct=1 vel=45 humanize=0.2 ". . . . 1 - - -"',
        "keys A,B,C melody vel=52 humanize=0.3 \"5 . . . 3' . . . | . . 2' . . . . .\"",
        'fx A,C line vel=40 "1 - - - - - - -"',
      ],
      ...header(60, "G:lydian", { name: "off", amount: null }),
      form: ["A:16", "B:16", "C:16", "A:16"],
      chords: { A: "I | II", B: "IV | I", C: "vi | IV" },
      tracks: [track("pad", "pad", "synth/glass-pad"), track("texture", "pad", "wavetable/glass-pad"), track("keys", "keys", "fm/glass-bell"), track("fx", "fx", "synth/wind-fx")],
    },
  },

  {
    id: "chiptune",
    name: "Chiptune",
    description: "8-bit pulse leads, fast arpeggios and square-wave hooks over simple drums.",
    body: `## Tempo & feel

- Feel: feel=off in the song header — machine-tight, flat velocities like the original sound chips. A clip's own feel= wins.
- Set tempo 120–180 BPM in 4/4 with straight 16ths; no swing and no humanize.
- Keep everything on the grid; the constraint is part of the sound.
- Push one fast section (arpeggio or drum break) to 16th or 32nd motion.

## Harmony

- Stay diatonic in major or minor; triads only, with an occasional dominant 7th.
- Loop I–V–vi–IV, i–VI–III–VII or I–IV–V–I.
- Use octave doubling and rapid broken-chord arpeggios instead of extensions.
- Add a chromatic passing tone in the bass to lead into a section.

## Form

- Plan 40 bars: intro 4, A 8, B 8, A 8, loop 8, ending 4.
- Keep A as the main loop, B as the contrast (relative key or faster arp).
- End with a short cadence, not a fade; chiptune songs stop on a hit.

## Roles & sounds

- lead: synth/square-lead for the main melody; synth/retro-lead for a second voice.
- bass: synth/pluck-bass on eighths or a walking 16th line.
- arp: a short pluck role running broken chords at 16ths.
- drums: a sampled electro kit when installed (sfz/uzu-kits/electro or sfz/sonic-pi-kits/electro), else drum/kit-trap for kick, snare and hats; keep patterns two-bar and repetitive.
- fx: sfx/coin for pickups and score accents.

## Mix

- Keep the mix dry and narrow; reverb only a touch on the lead.
- Bright and mid-forward: let pulses dominate above 2 kHz and keep the bass short.
- Balance voices like a small ensemble; no element should be buried.

## Pitfalls

- Do not add swing or humanize; the grid is the style.
- Do not use lush pads or long tails; chiptune is dry and short.
- Do not write more than three melodic voices at once; texture comes from arps.
- Do not let the bass overlap the lead register; keep it low and short.
- Do not use complex extended chords; triads and arpeggios carry the harmony.
`,
    template: {
      mixProfile: "game-chiptune",
      reverb: "room-small",
      clips: [
        'lead A,B,loop melody vel=80 "1 . 3 . 5 . 3 . | 4 . 6 . 5 - - -"',
        'bass A,B,loop line oct=-1 vel=80 "c1 . c5 . c1 . c5 ."',
        'drums A,B,loop "k . s . k . s ." hats="x*8"',
        "arp intro,A,B,loop,ending arp rate=1/16 direction=up range=2 vel=60",
      ],
      ...header(150, "C:major", { name: "off", amount: null }),
      form: ["intro:4", "A:8", "B:8", "A:8", "loop:8", "ending:4"],
      chords: { intro: "I", A: "I | V | vi | IV", B: "I | IV | V | I", loop: "vi | IV | I | V", ending: "I" },
      tracks: [track("lead", "lead", "synth/square-lead"), track("bass", "bass", "synth/pluck-bass"), track("drums", "drums", "drum/kit-trap"), track("arp", "arp", "synth/pluck-arp")],
    },
  },

  {
    id: "orchestral-hybrid-trailer",
    name: "Orchestral Hybrid Trailer",
    description: "Epic hybrid cues: string ostinatos, brass swells, impacts and sub drops.",
    body: `## Tempo & feel

- Feel: feel=straight feel.amount=0.6 in the song header — an ensemble on the grid with strong downbeat accents. A clip's own feel= wins.
- Set tempo 90–140 BPM in 4/4 or 6/8; keep the pulse strict and the ostinato relentless.
- Use half-time drums under a double-time string ostinato for scale.
- Reserve rubato and ritardando for the final bars only.

## Harmony

- Work in Aeolian or Phrygian; harmonic minor for the darkest cues.
- Loop i–VI–III–VII, i–iv–v–i or i–bII–i with pedal tones and open fifths.
- Use modal mixture (bVI, bVII, iv in major) and a Picardy third only at the very end.
- Keep the low brass on roots and fifths; strings carry the moving inner lines.

## Form

- Plan 72 bars: intro 8, build 16, hit 8, theme 16, drop 16, outro 8.
- Escalate by layering: strings, then brass, then percussion, then full tutti at the drop.
- Place impacts on section boundaries and one sub drop at the biggest transition.

## Roles & sounds

- strings: synth/string-ensemble for the ostinato and bed; a recorded string section for the theme when installed (sfz/vsco-strings/violins), else synth/lush-strings. Phrase the build with \`shape=rise\` (\`dyn=p\` to \`dyn=ff\` across sections) and the theme with \`shape=arch\`; expression curves are on for pads and leads.
- brass: fm/brass-horn for swells and hits; keep stabs short.
- drums: a recorded kit with four toms when installed (sfz/naked-drums/kit), else another recorded kit; a big low tom/kick pattern (t3 t4 with k), doubled with an impact on downbeats and a crash (c) into each section.
- fx: synth/riser under builds and fx/sub-drop at the drop.
- keys/choir: add a choir or bell layer for the final theme if it needs lift.

## Mix

- Keep the sub 30–60 Hz clean and mono; high-pass everything else away from it.
- Wide strings, centered brass and drums; automate brightness up through the build.
- Leave 6–8 dB of headroom before the drop so the tutti lands hard.

## Pitfalls

- Do not peak early; save the full ensemble for the drop.
- Do not let the ostinato and the melody fight in the same octave.
- Do not overuse risers; one per build, not one per bar.
- Do not skip the low end; hybrid cues live on the sub.
- Do not end on a fade; hit the last chord and stop.
`,
    template: {
      mixProfile: "orchestral",
      reverb: "hall-large",
      clips: [
        'strings intro,build,theme,drop,outro chord voicing=spread vel=70 "1 - - - - - - -"',
        'brass hit,theme,drop chord voicing=close vel=90 "1 - - . 1 - - ."',
        'drums build,hit,drop "k . . k s . . . | k . k . s . s s"',
        'fx hit line vel=90 "1 - - - - - - -"',
      ],
      ...header(110, "D:minor", { name: "straight", amount: 0.6 }),
      form: ["intro:8", "build:16", "hit:8", "theme:16", "drop:16", "outro:8"],
      chords: { intro: "i", build: "i | VI | III | VII", hit: "i | bII | i", theme: "i | iv | v | i", drop: "i | VI | III | VII", outro: "i" },
      tracks: [track("strings", "pad", "synth/string-ensemble"), track("brass", "pad", "fm/brass-horn"), track("drums", "drums", "drum/kit-trap"), track("fx", "fx", "fx/sub-drop")],
    },
  },
];

export const STYLE_CARDS: readonly StyleCard[] = [...SONG_STYLE_CARDS, ...GAME_STYLE_CARDS, ...BAND_STYLE_CARDS];
