import type { StyleCard } from "../Interfaces/StyleCard";

export const BAND_STYLE_CARDS: readonly StyleCard[] = [
  {
    id: "rock-band",
    name: "Rock Band",
    description: "Guitar-driven rock: driven rhythm guitar, picked bass locked to the kick, a full acoustic kit.",
    body: `## Tempo & feel

- 100–150 BPM in 4/4, feel=rock feel.amount=0.8; humanize 0.15–0.25.
- Backbeat on 2 and 4, kick on 1 and the "and" of 3; crash on section downbeats, ride or open hats in the chorus.

## Harmony

- Aeolian or Mixolydian; power chords and triads, i–bVI–bIII–bVII, I–bVII–IV, i–iv–bVII.
- Keep the rhythm guitar in close voicings around E3–E4; let the bass play roots and octaves.

## Form

- intro 4, verse 8, chorus 8, verse 8, chorus 8, bridge 8, chorus 8; lift the chorus with drive, open hats and a crash.

## Roles & sounds

- drums: sfz/naked-drums/kit (studio rock) or sfz/big-rusty-drums/kit (garage), else another recorded kit; fill=every:4.
- bass: sfz/blue-bass/picked (pick, amp chain) or sfz/growly-bass/amp; \`line style=root8\` (root eighths with approaches into changes), \`style=octave\` for a lifting chorus.
- guitar: sfz/green-guitar/crunch strummed with \`chord style=strum\`: palm-muted eighth downstrokes in the verse (\`articulation=palm-mute "d d d d d d d d"\`), an open \`"d . d u . u d u"\` chorus; a second take panned opposite. sfz/emily-guitar/crunch has no switchable articulations: use muted chucks (\`x\`) or short strokes (\`d^\`) for its verse.
- lead: sfz/green-guitar/lead or sfz/emily-guitar/lead for solos and hooks; drive and tone macros shape the amp.
- Without guitar packs use plaits/plucked-string through chain=guitar-crunch.

## Mix

- Guitars panned −0.4/+0.4, bass and kick centered; duck the bass under the kick.
- Keep the lead 2–3 dB over the rhythm guitars; space=0.2–0.3 on the lead only.

## Pitfalls

- Do not write guitar parts as block chords; strum them (\`style=strum\`) on eighths and leave air on 2 and 4.
- Do not stack three driven guitars in the same register.
- Do not let the bass wander off the roots under a busy guitar riff.
`,
    template: {
      mixProfile: "rock",
      reverb: "studio",
      clips: [
        'drums A,B "k . s . k k s . | k . s . k . s s" hats="x*8"',
        'bass A,B line oct=-1 vel=86 "c1 c1 c1 c1 c1 c1 c1 c1"',
        'guitar intro,A,B chord vel=85 "1 . 1 . 1 . 1 ."',
        'lead B melody vel=82 "5 . . 4 3 . 2 . | 1 - - - . . . ."',
      ],
      tempo: 120,
      key: "E:minor",
      meter: "4/4",
      swing: 0,
      feel: { name: "rock", amount: 0.8 },
      form: ["intro:4", "A:8", "B:8", "A:8", "B:8"],
      chords: { intro: "i | bVI", A: "i | bVI | bIII | bVII", B: "iv | bVI | bVII | V" },
      tracks: [
        { id: "drums", role: "drums", sound: "drum/kit-trap" },
        { id: "bass", role: "bass", sound: "synth/pluck-bass" },
        { id: "guitar", role: "keys", sound: "plaits/plucked-string" },
        { id: "lead", role: "lead", sound: "synth/saw-lead" },
      ],
    },
  },
  {
    id: "funk",
    name: "Funk",
    description: "Tight sixteenth-note funk: syncopated fingered bass with ghost notes, clean muted guitar, clav and e-piano.",
    body: `## Tempo & feel

- 95–115 BPM in 4/4, feel=funk feel.amount=0.8 (swung 16ths, pushed hats).
- Everything locks to the one: kick and bass land together on beat 1, then syncopate.

## Harmony

- Dorian and Mixolydian vamps on dominant and minor seventh chords: i7–IV7, I7–IV7, a two-chord vamp per section.
- Ninths and thirteenths on the keys; the guitar plays two- or three-note shapes high on the neck.

## Form

- intro 4, groove A 8, groove B 8, break 4, A 8; change texture, not chords.

## Roles & sounds

- drums: sfz/naked-drums/kit with ghost=0.35 and closed 16th hats; fill=every:8.
- bass: sfz/blue-bass/fingered (fingered, ghost and staccato articulations) with \`line style=syncopated ghost=0.2\` (dead notes and octave pops on the sixteenths), or written \`:ghost\` and \`:staccato\` notes between the roots.
- guitar: sfz/black-guitar/clean on 16th chops: \`chord style=strum "[d x] [u x] [x u] [d x]"\` with articulation=staccato (sfz/green-guitar/clean has palm-mute and hammer-on too); keep it bright and dry. sfz/emily-guitar/clean has no switchable articulations: its \`x\` chucks and \`d^\` strokes play as short notes.
- keys: sfz/vcsl-keys/clavisynth or synth/clav for the riff; sfz/sullivan-epianos/wurlitzer (its epiano chain: sound.drive for bark, sound.motion for tremolo) or synth/wurli for sevenths.
- horns: sfz/mtg-sax/tenor or sfz/mtg-sax/alto stabs and answers on the offbeats, sfz/bear-sax/baritone (articulation=staccato or marcato) doubling the bass riff an octave up.
- Without recordings use synth/pluck-bass and plaits/plucked-string.

## Mix

- Bass and kick centered and loud; guitar and clav panned apart; little reverb.

## Pitfalls

- Do not fill every 16th; the rests are the groove.
- Do not let the guitar and clav play the same rhythm in the same register.
- Do not quantize the ghost notes to full velocity.
`,
    template: {
      mixProfile: "pop",
      reverb: "room-warm",
      clips: [
        'drums intro,A,B "k . . k s . . k | . k . . s . k ." hats="x*8" humanize=0.15',
        'bass A,B line oct=-1 vel=84 "c1 . . c1 . c5 c7 c8"',
        'guitar A,B chord vel=70 ". 1 . 1 . 1 . 1"',
        'keys B chord vel=72 "1 . . 1 . 1 . ."',
      ],
      tempo: 104,
      key: "E:dorian",
      meter: "4/4",
      swing: 0,
      feel: { name: "funk", amount: 0.8 },
      form: ["intro:4", "A:8", "B:8", "A:8"],
      chords: { intro: "i7", A: "i7 | IV7", B: "bVII7 | IV7" },
      tracks: [
        { id: "drums", role: "drums", sound: "drum/kit-trap" },
        { id: "bass", role: "bass", sound: "synth/pluck-bass" },
        { id: "guitar", role: "keys", sound: "plaits/plucked-string" },
        { id: "keys", role: "keys", sound: "synth/clav" },
      ],
    },
  },
  {
    id: "indie-pop",
    name: "Indie Pop",
    description: "Jangly indie pop: clean arpeggiated guitars, a melodic bass, roomy drums and a warm lo-fi edge.",
    body: `## Tempo & feel

- 110–135 BPM in 4/4, feel=pushed feel.amount=0.5 or straight; humanize 0.25.
- Driving eighth-note hats or a floor-tom beat; snare on 2 and 4.

## Harmony

- Major keys with borrowed chords: I–V–vi–IV, I–iii–IV–iv, vi–IV–I–V; add9 and sus2 colors.
- Guitar arpeggios and open strings ringing over the changes.

## Form

- intro 4, verse 8, chorus 8, verse 8, chorus 8, outro 4; double the guitar in the chorus.

## Roles & sounds

- drums: sfz/big-rusty-drums/kit (roomy, vintage) or sfz/naked-drums/kit.
- bass: sfz/big-little-bass/pluck (short, thumpy) or sfz/pasta-bass/flat-picked (twangy six-string); melodic eighths that move by step, or \`line style=root8 approach=0.6\`.
- guitar: sfz/green-guitar/clean or sfz/shiny-guitar/archtop fingerpicked (\`chord style=pick pick=arpeggio\`, open strings ringing), a strummed crunch guitar (sfz/green-guitar/crunch, \`style=strum\`) in the chorus; for an acoustic take strum sfz/martin-guitar/steel.
- keys: synth/glass-keys or fm/tine-keys with chain=tape-keys for a lo-fi wobble.

## Mix

- Guitars wide, bass centered; space=0.3–0.4 on guitars and keys; keep the vocal range 1–4 kHz for the lead line.

## Pitfalls

- Do not compress the life out of the drums; the room is part of the sound.
- Do not let two clean guitars arpeggiate the same pattern.
`,
    template: {
      mixProfile: "pop",
      reverb: "kplate",
      clips: [
        'drums A,B "k . s . k k s ." hats="x*8"',
        'bass A,B line oct=-1 vel=80 "c1 . c1 . c5 . c1 ."',
        "guitar intro,A,B arp rate=1/8 direction=up range=1 vel=64",
        'keys B,outro chord vel=60 "1 - - - 1 - - -"',
      ],
      tempo: 124,
      key: "D:major",
      meter: "4/4",
      swing: 0,
      feel: { name: "pushed", amount: 0.5 },
      form: ["intro:4", "A:8", "B:8", "A:8", "B:8", "outro:4"],
      chords: { intro: "I | V", A: "I | V | vi | IV", B: "IV | I | V | vi", outro: "I" },
      tracks: [
        { id: "drums", role: "drums", sound: "drum/kit-trap" },
        { id: "bass", role: "bass", sound: "synth/pluck-bass" },
        { id: "guitar", role: "arp", sound: "plaits/plucked-string" },
        { id: "keys", role: "keys", sound: "synth/glass-keys" },
      ],
    },
  },
  {
    id: "jazz-trio",
    name: "Jazz Trio",
    description: "Small-group jazz: walking upright bass, brushes or ride, archtop guitar or piano comping on seventh chords.",
    body: `## Tempo & feel

- Swing 120–200 BPM (feel=jazz or swing8, feel.amount=0.8); ballads 60–80 BPM with brushes.
- Ride cymbal pattern and hi-hat on 2 and 4; the bass walks quarter notes.

## Harmony

- ii–V–I in major and minor, turnarounds (I–vi–ii–V), tritone substitutes; seventh, ninth and thirteenth chords.
- Comp in rootless voicings around C4; leave the root to the bass.

## Form

- head A 8, A 8, B 8, A 8 (AABA), then solos over the same form, head out.

## Roles & sounds

- drums: sfz/virtuosity-drums/kit (sticks, ride) or sfz/swirly-drums/brushes for ballads; else another recorded kit.
- bass: sfz/meat-bass/upright (pizzicato, arco for ballads) or sfz/sneaky-bass/upright (soft late-night pizzicato, ghost and mute notes); \`line style=walking\` walks chord tones on the beat with chromatic approaches into each change.
- guitar: sfz/shiny-guitar/archtop (pickup, warm) or sfz/black-guitar/clean comping on 2 and 4 (\`chord style=strum ". d^ . d^"\`); sfz/shiny-guitar/acoustic for an unplugged sound.
- keys: sfz/salamander/grand when installed (sfz/osiris-piano/warm for a hushed ballad), else synth/e-piano; \`chord style=piano lh=none roll=0.3\` (the bass has the roots) with sparse right-hand stabs. sfz/vcsl-mallets/vibraphone comps or solos instead of the piano.
- horn: sfz/mtg-sax/tenor or sfz/mtg-sax/alto for the head and solos (slur phrases with \`~\` so they play legato; vibrato and expression come from the phrasing), sfz/vcsl-winds/tenor-sax as a breathier alternative.
- Solo cello (sfz/bigcat-cello/cello) can carry a ballad melody.

## Mix

- Natural and dynamic: little compression, space=0.3 on everything, bass centered and present.

## Pitfalls

- Do not play the root in the comping instrument when the bass walks.
- Do not straighten the swing; keep feel and humanize on.
- Do not let the drums play rock fills.
`,
    template: {
      mixProfile: "jazz",
      reverb: "room-warm",
      clips: [
        'drums A,B "k . . . s . . ." hats="[. x]*4" humanize=0.3',
        "bass A,B line style=walking vel=80 humanize=0.25",
        'keys A,B chord voicing=drop2 vel=66 humanize=0.3 ". 1 . . . 1 . ."',
      ],
      tempo: 140,
      key: "F:major",
      meter: "4/4",
      swing: 0,
      feel: { name: "jazz", amount: 0.8 },
      form: ["A:8", "A:8", "B:8", "A:8"],
      chords: { A: "ii7 | V7 | Imaj7 | VI7", B: "IVmaj7 | iv7 | iii7 | VI7" },
      tracks: [
        { id: "drums", role: "drums", sound: "drum/kit-trap" },
        { id: "bass", role: "bass", sound: "synth/pluck-bass" },
        { id: "keys", role: "keys", sound: "synth/e-piano" },
      ],
    },
  },
  {
    id: "soul-rnb",
    name: "Soul & R&B",
    description: "Warm soul and neo-soul: Wurlitzer and Rhodes-style keys, fingered bass, tight pocket drums and horn lines.",
    body: `## Tempo & feel

- 70–100 BPM in 4/4, feel=laidback feel.amount=0.6 (neo-soul drags behind the beat) or straight for classic soul.
- Backbeat on 2 and 4 with ghost notes; the hi-hat swings its sixteenths a little.

## Harmony

- Minor ninths, major sevenths and dominant thirteenths: ii9–V13–Imaj9, i9–iv9, IVmaj7–iii7–vi9.
- Keys voice four-note chords around middle C; the bass plays roots and fifths with chromatic approaches.

## Form

- intro 4, verse 8, chorus 8, verse 8, chorus 8, bridge 8, chorus 8.

## Roles & sounds

- drums: sfz/naked-drums/kit with ghost=0.35, or sfz/swirly-drums/brushes for a ballad.
- bass: sfz/blue-bass/fingered (ghost and staccato articulations) or sfz/swag-bass/clean for a dead-string Motown thump.
- keys: sfz/sullivan-epianos/wurlitzer (epiano chain; sound.motion for tremolo, sound.drive for bark), sfz/vcsl-keys/fm-piano for an 80s ballad, sfz/headroom-piano/intimate for soft piano.
- horns: sfz/mtg-sax/alto or sfz/mtg-sax/tenor for answers between vocal phrases and a solo; slur lines with \`~\` so they play legato.
- guitar: sfz/black-guitar/clean with short chops or sfz/shiny-guitar/archtop double stops.
- pad: synth/string-pad low, only in choruses.

## Mix

- Warm and round: keys and bass forward, little high end, space=0.3 on keys and horns, room=0.25 on drums.

## Pitfalls

- Do not play triads; the color is in the ninths and sevenths.
- Do not let keys, guitar and horns play at the same time in the same register.
`,
    template: {
      mixProfile: "hiphop",
      reverb: "plate-dark",
      clips: [
        'drums A,B "k . . s . k . . | k . k s . . . ." hats="x*8" humanize=0.2',
        'bass A,B line oct=-1 vel=80 "c1 . . c1 . c5 . . | c1 . c3 . c5 . . ."',
        'keys intro,A,B chord voicing=drop2 vel=64 "1 - . 1 - - . ."',
        'horn B melody vel=80 "5 . 6 . 1\' - - - | 6 . 5 . 3 - - -"',
      ],
      tempo: 86,
      key: "Eb:major",
      meter: "4/4",
      swing: 0,
      feel: { name: "laidback", amount: 0.6 },
      form: ["intro:4", "A:8", "B:8", "A:8", "B:8"],
      chords: { intro: "Imaj7 | IVmaj7", A: "ii7 | V7 | Imaj7 | vi7", B: "IVmaj7 | iii7 | ii7 | V7" },
      tracks: [
        { id: "drums", role: "drums", sound: "drum/kit-trap" },
        { id: "bass", role: "bass", sound: "synth/pluck-bass" },
        { id: "keys", role: "keys", sound: "synth/wurli" },
        { id: "horn", role: "lead", sound: "fm/brass-horn" },
      ],
    },
  },
  {
    id: "world-folk",
    name: "World & Folk",
    description: "Acoustic world and folk colors: guitars, mandolin, banjo, balafon, kalimba, mbira, harmonica and hand drums.",
    body: `## Tempo & feel

- West African: 6/8 or 12/8 bell patterns at 100–130 BPM, interlocking ostinatos; folk: 4/4 or 3/4 at 80–120 BPM, feel=pushed.
- Hand percussion carries the groove; a full kit is optional.

## Harmony

- Pentatonic and modal: major pentatonic, Mixolydian and Dorian; one or two chords per section, drones welcome.
- Repeating cells of two to four bars that shift against each other (polyrhythm), not chord progressions.

## Form

- intro 4, groove A 8, groove B 8, A 8 with a solo instrument on top, outro 4.

## Roles & sounds

- melody/ostinato: sfz/vcsl-mallets/balafon, sfz/vcsl-mallets/kalimba, sfz/vcsl-mallets/mbira (traditional tunings, keep to pentatonic notes), sfz/vcsl-plucked/dan-tranh (articulation=tremolo or vibrato for bends).
- folk lead: sfz/vcsl-winds/harmonica (articulation=vibrato on long notes), sfz/vcsl-winds/recorder, sfz/ixox-flute/flute, sfz/vcsl-winds/ocarina for game and fantasy themes.
- strings: sfz/martin-guitar/steel strummed (\`chord style=strum\`), sfz/freepats-guitar/nylon or sfz/philharmonia-plucked/guitar fingerpicked (\`chord style=pick\`, articulation=harmonic for bell tones), sfz/philharmonia-plucked/mandolin (articulation=tremolo on long notes), sfz/ganjo/banjo, sfz/philharmonia-plucked/banjo or sfz/vcsl-plucked/strumstick picked, sfz/vcsl-plucked/folk-harp arpeggios.
- percussion: sfz/gogodze-phu-i/bobobo (lanes k, t1–t4, s), sfz/gogodze-phu-i/cajon, sfz/vcsl-hand-drums/congas or sfz/vcsl-hand-drums/bongos on the tom and snare lanes.
- bass: sfz/war-tuba/tuba for brass-band oompah, sfz/meat-bass/upright for folk.
- drone/fx: sfz/vcsl-winds/didgeridoo (one phrase per key).

## Mix

- Natural room sound (room=0.3 on drums and percussion, \`master room.reverb=room-warm\`), wide percussion, the lead instrument centered and dry enough to speak.

## Pitfalls

- Do not force Western cadences onto modal grooves.
- Do not stack several ostinatos in the same register; space them an octave apart.
`,
    template: {
      mixProfile: "neutral",
      reverb: "hall",
      clips: [
        'drums A,B "k . s . k . s ." hats="x*8"',
        'bass A,B line oct=-1 vel=78 "c1 . c5 . c1 . c5 ."',
        "ostinato intro,A,B,outro arp rate=1/8 direction=updown range=2 vel=62",
        'lead B melody vel=74 "5 . 4 . 3 . 2 . | 1 - - - 2 - - -"',
      ],
      tempo: 112,
      key: "G:mixolydian",
      meter: "4/4",
      swing: 0,
      feel: { name: "pushed", amount: 0.4 },
      form: ["intro:4", "A:8", "B:8", "A:8", "outro:4"],
      chords: { intro: "I", A: "I | bVII", B: "IV | I", outro: "I" },
      tracks: [
        { id: "drums", role: "drums", sound: "drum/kit-trap" },
        { id: "bass", role: "bass", sound: "synth/pluck-bass" },
        { id: "ostinato", role: "arp", sound: "fm/marimba" },
        { id: "lead", role: "lead", sound: "synth/whistle-lead" },
      ],
    },
  },
];
