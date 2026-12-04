import type { StyleCard } from "../Interfaces/StyleCard";
import { StyleCardTemplateParts } from "../Models/StyleCardTemplateParts";

const header = StyleCardTemplateParts.header;
const track = StyleCardTemplateParts.track;

export const GAME_STYLE_CARDS: readonly StyleCard[] = [
  {
    id: "fantasy-exploration",
    name: "Fantasy Exploration",
    description: "Warm, curious cues with mallets, flutes and modal shifts for discovery.",
    body: `## Tempo & feel

- Feel: feel=laidback feel.amount=0.5 in the song header — relaxed, slightly behind the beat. A clip's own feel= wins.
- Set tempo 70–100 BPM in 4/4, 3/4 or 6/8; use light swing only in 6/8.
- Let phrases breathe: leave a beat of air between melodic answers.
- Keep percussion sparse or absent; the melody and harmony carry the motion.

## Harmony

- Use major, Mixolydian, Dorian or Lydian; shift mode between sections rather than changing key.
- Prefer open fifths, add9 and 6/9 voicings; avoid dominant tension.
- Typical moves: I–IV–I, I–vi–ii–V (gentle), i–IV–i (Dorian), I–bVII–IV–I (Mixolydian).
- Let a drone or pedal ring under the changes to keep the world continuous.

## Form

- Plan 32–48 bars through-composed: A 8, B 8, A' 8, C 8, coda 4.
- Introduce each new theme with one instrument, then double it on the repeat.
- End on an open chord (add9 or sus2) or return to the opening theme; avoid a hard final cadence.

## Roles & sounds

- keys: fm/music-box or fm/harpsichord for the main theme and ornaments.
- lead: a recorded flute when installed (sfz/ixox-flute/flute), else synth/whistle-lead, for lyrical answers; keep it soft and breathy (\`dyn=mp shape=arch vibrato=0.3\`).
- pad: synth/string-pad as the bed (\`dyn=p\`, its expression swells each phrase); synth/choir-pad for wonder and reveal moments.
- arp: a gentle pluck pattern for motion in travel sections.
- percussion: hand drums, soft mallets or brushes (sfz/swirly-drums/brushes when installed) only when the scene needs walking pace.

## Mix

- Warm and airy: keep the top smooth above 10 kHz and give the theme a medium hall.
- Keep the bed 6–10 dB under the melody; let the bass stay light.
- Use gentle stereo width on the pad and keep mallets centered.

## Pitfalls

- Do not write battle drums; this style moves, it does not fight.
- Do not change key every four bars; shift mode or color instead.
- Do not bury the melody under pads.
- Do not resolve every phrase; leave questions open for the next scene.
- Do not use harsh leads or distorted sounds.
`,
    template: {
      mixProfile: "orchestral",
      reverb: "hall",
      clips: [
        'keys A,B,C melody vel=60 humanize=0.2 "5 . 3 . 1 . 3 . | 4 . 2 . 7, . 2 ."',
        'lead B,C melody vel=70 humanize=0.2 "1 - - 2 3 - - - | 5 - 4 - 3 - - -"',
        'pad A,B,C,coda chord voicing=spread vel=55 "1 - - - - - - -"',
        "arp A,C arp rate=1/8 direction=updown range=2 vel=55",
      ],
      ...header(88, "G:mixolydian", { name: "laidback", amount: 0.5 }),
      form: ["A:8", "B:8", "A:8", "C:8", "coda:4"],
      chords: { A: "I | IV | I | V", B: "I | bVII | IV | I", C: "vi | ii | V | I", coda: "I" },
      tracks: [track("keys", "keys", "fm/music-box"), track("lead", "lead", "synth/whistle-lead"), track("pad", "pad", "synth/string-pad"), track("arp", "arp", "synth/pluck-arp")],
    },
  },

  {
    id: "battle-action",
    name: "Battle Action",
    description: "Fast, aggressive combat cues: driving drums, distorted leads and brass hits.",
    body: `## Tempo & feel

- Feel: feel=pushed feel.amount=0.6 in the song header — hats and snare ride ahead of the kick for urgency. A clip's own feel= wins.
- Set tempo 130–180 BPM in 4/4; keep 8th or 16th motion constant.
- Use a driving four-on-the-floor or a double-kick pattern; no swing, minimal humanize.
- Add one half-time break before the final section to reset the energy.

## Harmony

- Work in minor, Phrygian or harmonic minor; keep the root movement strong.
- Loop i–bVII–bVI–V, i–iv–bVII–III or i–bII–i with power-chord voicings.
- Use ostinato figures on the root and fifth; add a raised 7th for harmonic-minor bite.
- Let the bass and low brass move in parallel; save chromatic runs for transitions.

## Form

- Plan 48 bars: intro 4, A 8, B 8, break 4, A' 8, B' 8, outro 8.
- Keep A as the chase loop and B as the heavy theme; vary the drums between them.
- Mark every section boundary with a cymbal, brass hit or impact.

## Roles & sounds

- drums: a sampled techno kit when installed (sfz/sonic-pi-kits/techno or sfz/uzu-kits/electro) for a hard driven kick and tight hats; fill=every:4 fill.style=toms fill.intensity=0.8 for tom runs into a crash, s= flams on the backbeat.
- bass: synth/reese-bass for the sustained low end; double with a short sub pluck on accents.
- lead: synth/sync-lead for the main hook; add a sync lead for counterlines.
- brass: fm/brass-horn for stabs and the final theme.
- fx: fx/sub-drop on downbeats and transitions.

## Mix

- Keep the kick and bass tight: mono below 120 Hz, no overlap.
- Push the midrange (1–3 kHz) for aggression; control the hats so they do not mask the lead.
- Keep the mix loud but leave 4–6 dB of headroom for the final hit.

## Pitfalls

- Do not let every section peak; the break must actually drop.
- Do not write long sustained chords under a fast ostinato; they turn to mud.
- Do not over-distort the lead until it masks the drums.
- Do not change tempo mid-cue; use half-time instead.
- Do not end quietly; finish on a hit or a hard cadence.
`,
    template: {
      mixProfile: "orchestral",
      reverb: "plate-dark",
      clips: [
        'drums A,B "k . s . k k s . | k . s . k . s s" hats="x*8"',
        'bass A,B line oct=-1 vel=86 "c1 c1 c1 c1 c1 c1 c2 c1"',
        'lead B melody vel=84 "1 . 1 . 2 . 1 . | 5 - - - 4 - 2 -"',
        'fx intro,break line vel=90 "1 - - - - - - -"',
      ],
      ...header(150, "E:phrygian", { name: "pushed", amount: 0.6 }),
      form: ["intro:4", "A:8", "B:8", "break:4", "A:8", "B:8", "outro:8"],
      chords: { intro: "i", A: "i | bVII | bVI | V", B: "i | iv | bVII | III", break: "i | bII | i", outro: "i" },
      tracks: [track("drums", "drums", "drum/kit-trap"), track("bass", "bass", "synth/reese-bass"), track("lead", "lead", "synth/sync-lead"), track("fx", "fx", "fx/sub-drop")],
    },
  },

  {
    id: "puzzle-casual",
    name: "Puzzle Casual",
    description: "Bright, bouncy loops with mallets and plucks for light puzzle play.",
    body: `## Tempo & feel

- Feel: feel=straight feel.amount=0.5 in the song header — light and even. A clip's own feel= wins.
- Set tempo 90–120 BPM in 4/4; keep the pulse light and steady with no swing.
- Use a soft bounce: kick on 1 and 3, claps or rim on 2 and 4, shakers on 8ths.
- Keep the groove friendly; density rises only in the last two bars of a loop.

## Harmony

- Stay in major or Lydian; simple triads with add9 and 6th color.
- Loop I–IV–V–I, I–vi–IV–V or IV–I–V–I; change chords every one or two bars.
- Use a secondary dominant (V of vi) for a gentle lift before the loop restarts.
- Keep voicings open and high; leave the low register to the bass.

## Form

- Build an 8- or 16-bar loop: A 8, B 8, then repeat with one layer added.
- Keep the ending open for the loop seam: no final cadence, no long tail (listen with \`loop: true\` checks the seam).
- Add a two-bar turnaround that hints at the next phrase without resolving it.

## Roles & sounds

- keys: fm/marimba for the main motif; rings/marimba for a softer variation.
- pluck: fm/kalimba or synth/pluck-synth for arpeggios and accents.
- bass: a short round bass on roots; keep it simple and low.
- drums: a light kit with soft kick and shakers (sh); drop the kick for one bar to breathe.
- fx: sfx/coin for reward moments; keep effects short.

## Mix

- Clean and bright: cut below 40 Hz, keep the top open but not harsh.
- Short reverb or none; the mix should feel close and playful.
- Balance the mallets forward; keep the bass and kick polite.

## Pitfalls

- Do not use distortion or dark timbres; this style stays friendly.
- Do not write dense jazz chords; simple triads read clearly.
- Do not let the loop end on a strong resolution; keep it turning.
- Do not hide the melody under arpeggios.
- Do not make the drums heavy; they support, they do not drive.
`,
    template: {
      mixProfile: "neutral",
      reverb: "room-small",
      clips: [
        'keys A,B melody vel=70 "1 . 3 . 5 . 3 . | 6 . 5 . 3 - - ."',
        "arp A,B arp rate=1/16 direction=up range=1 vel=52",
        'bass A,B line oct=-1 vel=76 "c1 . . c5 c1 . c5 ."',
        'drums A,B "k . s . k . s ." hats="[. x]*4"',
      ],
      ...header(104, "C:major", { name: "straight", amount: 0.5 }),
      form: ["A:8", "B:8"],
      chords: { A: "I | IV | V | I", B: "I | vi | IV | V" },
      tracks: [track("keys", "keys", "fm/marimba"), track("arp", "arp", "fm/kalimba"), track("bass", "bass", "synth/pluck-bass"), track("drums", "drums", "drum/kit-trap")],
    },
  },

  {
    id: "horror-tension",
    name: "Horror Tension",
    description: "Slow dread: drones, dissonant clusters and sparse shocks for suspense.",
    body: `## Tempo & feel

- Feel: feel=off in the song header — no groove; tension comes from timing you write. A clip's own feel= wins.
- Work at 40–90 BPM in 4/4, or let tempo dissolve into a drone; no swing.
- Prefer slow swells (8–16 bars) over rhythmic patterns.
- Place events sparsely: one new sound every 4–8 bars, never a steady beat unless the brief asks.

## Harmony

- Use minor, Phrygian or atonal material: minor seconds, tritones, clusters and unresolved suspensions.
- Hold a drone on the tonic and move one voice by semitone.
- Avoid cadences and consonant thirds; let intervals stay open or grinding.
- Use pitch drift and detuning as harmony: two close tones beating against each other.

## Form

- Plan a slow arc: bed 16, build 16, event 8, aftermath 16; total 56–64 bars.
- Introduce the drone first, then add one high tension layer, then the shock.
- After the peak, strip back to the drone; do not return to the opening material unchanged.

## Roles & sounds

- pad: synth/tension-drone as the low bed; synth/dark-pad for the slow swell.
- texture: recorded metal taps from the SFX library (find_sounds "metal hit") or fm/perc for scattered, unsettling grains.
- fx: fx/noise-sweep for approach; keep it rare and distant.
- keys: fm/tubular-bell for a single high, ringing event.
- percussion: none, or a single low hit at the peak.

## Mix

- Dark and deep: keep the sub present and roll off above 6–8 kHz unless a shock needs it.
- Use long reverb and long delays on the high layers; keep the low end dry.
- Keep levels low and let one event be loud; contrast does the work.

## Pitfalls

- Do not fill the silence; dread lives in the gaps.
- Do not resolve the dissonance; resolution releases tension.
- Do not use steady drum loops; they turn horror into action.
- Do not make everything loud; one shock is enough.
- Do not use bright, cheerful timbres even briefly unless it is a deliberate contrast.
`,
    template: {
      mixProfile: "ambient",
      reverb: "cathedral",
      clips: [
        'pad bed,build,event,aftermath chord voicing=spread vel=55 "1 - - - - - - -"',
        'dark build,event chord voicing=close oct=-1 vel=60 "1 - - - - - - -"',
        'keys bed,build,aftermath melody vel=50 ". . . . 1 . . . | . . . . . . 2 ."',
        'fx event line vel=80 "1 - - - - - - -"',
      ],
      ...header(60, "C:phrygian", { name: "off", amount: null }),
      form: ["bed:16", "build:16", "event:8", "aftermath:16"],
      chords: { bed: "i", build: "i | bII", event: "bII | i", aftermath: "i" },
      tracks: [track("pad", "pad", "synth/tension-drone"), track("dark", "pad", "synth/dark-pad"), track("keys", "keys", "fm/tubular-bell"), track("fx", "fx", "fx/noise-sweep")],
    },
  },

  {
    id: "menu-theme",
    name: "Menu Theme",
    description: "Calm, loopable background music that stays out of the way in menus.",
    body: `## Tempo & feel

- Feel: feel=straight feel.amount=0.5 in the song header — calm and even. A clip's own feel= wins.
- Set tempo 80–110 BPM in 4/4; keep the groove even and unhurried, no swing.
- Keep dynamics flat: the theme must survive endless looping without fatigue.
- Avoid accents that draw attention; let the listener tune in and out.

## Harmony

- Use major, Mixolydian or a gentle minor; I–vi–IV–V, IV–I–V–I or I–IV–vi–V.
- Add color with add9, 6th and maj7 chords; avoid strong dominant tension.
- Change chords every two or four bars; keep one chord tone ringing across changes.
- Modulate up a whole step only for a long session variation, not inside the loop.

## Form

- Build a 16- or 32-bar loop: A 8, B 8, repeat with a small textural change.
- Make the loop seam invisible: match the reverb tail and avoid a final cadence (listen with \`loop: true\` checks it).
- Provide a short intro sting and a soft ending for the first launch, then loop the body.

## Roles & sounds

- keys: synth/e-piano (or fm/tine-keys for an 80s color) for chords and the main motif; keep it soft.
- pad: wavetable/pwm-pad as the bed; let it breathe slowly.
- bass: synth/sub-bass on roots, long and quiet.
- arp: synth/pluck-arp at low level for gentle motion.
- lead: a recorded flute when installed (sfz/ixox-flute/flute), else synth/whistle-lead, for a short melodic answer every 8 bars.

## Mix

- Mid-forward and controlled: tame sub-bass and high hats so the mix never startles.
- Use a medium hall on the pad and a short delay on the lead.
- Keep everything 6–10 dB below game-cue loudness; the menu sits under dialogue and UI sounds.

## Pitfalls

- Do not write a hook that demands attention; the theme is furniture with taste.
- Do not change the mix between loops; the seam must be inaudible.
- Do not use loud transients or sharp attacks.
- Do not run out of variation; prepare two or three layers to toggle.
- Do not end the loop on the tonic with a strong cadence.
`,
    template: {
      mixProfile: "neutral",
      reverb: "verbity",
      clips: [
        'keys A,B chord vel=62 humanize=0.2 "1 . . 1 . . 1 ."',
        'pad A,B chord voicing=spread vel=55 "1 - - - - - - -"',
        'bass A,B line oct=-1 vel=72 "c1 . . . c5 . . ."',
        'lead B melody vel=66 "3 - - 2 1 - - - | 5 - - 4 3 - - -"',
      ],
      ...header(96, "F:major", { name: "straight", amount: 0.5 }),
      form: ["A:8", "B:8"],
      chords: { A: "I | vi | IV | V", B: "IV | I | V | I" },
      tracks: [track("keys", "keys", "synth/e-piano"), track("pad", "pad", "wavetable/pwm-pad"), track("bass", "bass", "synth/sub-bass"), track("lead", "lead", "synth/whistle-lead")],
    },
  },

  {
    id: "jingle-stinger",
    name: "Jingle Stinger",
    description: "Short bright musical hits: logo stings, rewards and transition cues.",
    body: `## Tempo & feel

- Feel: feel=straight feel.amount=0.5 in the song header — tight hits on the grid. A clip's own feel= wins.
- Write 2–8 bars at 100–140 BPM in 4/4; state the idea immediately.
- Start on the downbeat or a single pickup note; no intro build unless the brief asks.
- Keep the rhythm simple: one syncopated accent is enough.

## Harmony

- Use bright major: IV–I, V–I or I–IV–V–I, with a final chord on the tonic.
- Add 6th, add9 or maj7 color on the last chord; avoid minor unless the brand is serious.
- Use an ascending melodic line or arpeggio to signal arrival.
- One borrowed chord (bVII or ii) can add lift before the final resolution.

## Form

- Structure: pickup 1 bar, hit 1–2 bars, resolve 1–2 bars, tail 1 bar.
- Keep the melody in one register and repeat it in the last bar for memorability.
- End on the tonic with a clean stop, or on a single ringing chord.

## Roles & sounds

- keys: fm/glass-bell for the main melodic hit; synth/music-box for sparkle.
- brass: fm/brass-horn for the final chord swell.
- drums: a single kick/snare/tambourine hit on the downbeat; no full beat needed.
- fx: fx/noise-sweep into the hit and fx/sub-drop on the final accent.
- bass: one low root note under the final chord only.

## Mix

- Loud, bright and immediate: cut below 40 Hz, keep the top open.
- Short reverb (0.8–1.5 s) and a fast attack; the whole cue should be over before the reverb is.
- Keep the last chord the loudest moment; peak under 0 dBFS with no clipping.

## Pitfalls

- Do not write a long intro; the sting must land in the first second.
- Do not leave the ending unresolved unless the brief wants a question.
- Do not use dense chords; two or three voices read better.
- Do not let reverb smear the final stop.
- Do not reuse the same hit for every cue; vary the melody, keep the shape.
`,
    template: {
      mixProfile: "pop",
      reverb: "plate-bright",
      clips: [
        'keys hit,resolve chord vel=90 "1 . . . 1 . . ."',
        'lead pickup melody vel=90 "5 . 6 . 7 . 1\' ."',
        'lead hit,resolve melody vel=90 "1\' - - - 5 - - -"',
        'bass hit,resolve line oct=-1 vel=86 "c1 - - - c1 - - -"',
        'fx hit line vel=90 "1 - - - . . . ."',
      ],
      ...header(120, "C:major", { name: "straight", amount: 0.5 }),
      form: ["pickup:1", "hit:2", "resolve:2", "tail:1"],
      chords: { pickup: "V", hit: "IV | I", resolve: "V | I", tail: "I" },
      tracks: [track("keys", "keys", "fm/glass-bell"), track("lead", "lead", "fm/brass-horn"), track("bass", "bass", "synth/sub-bass"), track("fx", "fx", "fx/sub-drop")],
    },
  },

  {
    id: "ui-sfx-set",
    name: "UI SFX Set",
    description: "Short interface and gameplay sounds: clicks, rewards, jumps and whooshes.",
    body: `## Tempo & feel

- Feel: feel=off in the song header — sound effects stay exactly where they are placed. A clip's own feel= wins.
- Treat every sound as a one-shot: 40–250 ms for UI, up to 1 s for game events.
- No tempo or meter applies; shape each event with a fast attack and a defined decay.
- Keep the pitch gesture directional: rising for positive, falling for negative, neutral for hover.

## Harmony

- Pitch is optional; when used, stay in the project's key and use simple intervals (octave, fifth, third).
- Rising two-note figures read as reward; a single short blip reads as confirmation.
- Avoid dense chords; one or two partials are enough at this length.
- Detune slightly for organic clicks, keep it clean for system sounds.

## Form

- Build a family, not single files: hover, click, confirm, cancel, error, reward, notification.
- Keep one shared character (same transient, same brightness) across the family.
- For each id, prepare 2–4 seeded variations so repeats do not fatigue.

## Roles & sounds

- sfx/coin for rewards and pickups; reserve it for positive moments only.
- sfx/laser for errors, zaps and sci-fi feedback; lower and shorter for a cancel.
- fm/glass-bell for notifications and confirmations: one short, gentle note.
- Clicks, hovers, transitions and confirmations: make them with make_sfx (a description, a recorded one-shot as base, or AI generation when it is on); keep the click the quietest member.
- Recorded footsteps from the SFX library (find_sounds "footsteps": carpet, concrete, grass, snow, wood) for movement and contact foley.
- Recorded one-shots when an SFX library pack is installed (find_sounds role=fx marks them oneShot): use one as a make_sfx base for real clicks, toggles and power-ups.

## Mix

- Dry by default; add only a short room or delay if the game world needs it.
- Normalize perceived loudness across the family, not peak: rewards can be a touch louder than hovers.
- Keep the top end controlled; UI sounds play on small speakers and often repeat.

## Pitfalls

- Do not let any one-shot exceed its intended length; long tails blur feedback.
- Do not make every sound loud; hierarchy prevents fatigue.
- Do not use the same gesture for confirm and cancel; direction must differ.
- Do not forget variation; identical repeats become annoying within minutes.
- Do not mask dialogue or music; check each sound against the bed.
`,
    template: {
      mixProfile: "neutral",
      reverb: "room-small",
      clips: [
        'coin reward line vel=90 "1 . . . 5 . . ."',
        'laser error line vel=85 "1 . . . . . . ."',
        'chime notification line vel=80 "1 . . . 5 . . ."',
      ],
      ...header(120, "C:major", { name: "off", amount: null }),
      form: ["hover:1", "click:1", "confirm:1", "cancel:1", "error:1", "reward:1", "notification:1"],
      chords: { hover: "I", click: "I", confirm: "I", cancel: "V", error: "I", reward: "IV", notification: "I" },
      tracks: [track("coin", "fx", "sfx/coin"), track("laser", "fx", "sfx/laser"), track("chime", "fx", "fm/glass-bell")],
    },
  },
];
