import { STANDARD_GUITAR } from "./playing.mjs";

const IDIOPHONES = "Idiophones/Struck Idiophones";
const PLUCKED = "Idiophones/Plucked Idiophones";
const ZITHERS = "Chordophones/Zithers";
const REEDS = "Aerophones/Reed Aerophones";
const FREE_REEDS = "Aerophones/Free Aerophones";
const EDGE_BLOWN = "Aerophones/Edge-blown Aerophones";
const MEMBRANES = "Membranophones/Struck Membranophones";

function layered(id, name, files, fields)
{
  const names = Object.keys(files);

  return { id, name, articulations: Object.fromEntries(names.map((articulation) => [articulation, { entry: files[articulation] }])), defaultArticulation: names[0], ...fields };
}

export const WORLD_PACKS = [
  {
    id: "vcsl-mallets",
    name: "VCSL Mallets and Lamellophones",
    source: "vcsl",
    tier: "recommended",
    summary: "Vibraphone, balafon, kalimba, mbira and hand chimes from the Versilian Community Sample Library.",
    instruments: [
      [
        "vibraphone",
        "Vibraphone (soft mallets)",
        `${IDIOPHONES}/Vibraphone - Soft Mallets.sfz`,
        [53, 89],
        ["vibraphone", "vibes", "mallet", "jazz", "lounge", "soft"],
        "Recorded vibraphone with soft mallets, two velocity layers, long natural ring: jazz, lounge and lo-fi.",
      ],
      [
        "vibraphone-hard",
        "Vibraphone (hard mallets)",
        `${IDIOPHONES}/Vibraphone - Hard Mallets.sfz`,
        [53, 89],
        ["vibraphone", "vibes", "mallet", "jazz", "bright"],
        "Recorded vibraphone with hard mallets: a brighter, more percussive attack for comping and solos.",
      ],
      [
        "balafon",
        "Balafon (hard mallets)",
        `${IDIOPHONES}/Balafon - Hard Mallet.sfz`,
        null,
        ["balafon", "mallet", "wooden", "african", "world", "percussive"],
        "Recorded West African balafon with hard mallets, three velocity layers, traditional tuning: percussive melodies, arps and hooks.",
      ],
      [
        "balafon-soft",
        "Balafon (soft mallets)",
        `${IDIOPHONES}/Balafon - Soft Mallet.sfz`,
        null,
        ["balafon", "mallet", "wooden", "african", "world", "soft"],
        "Recorded balafon with soft mallets: rounder and warmer, traditional tuning.",
      ],
      [
        "kalimba",
        "Kalimba",
        `${PLUCKED}/Kalimba, Tanzania.sfz`,
        null,
        ["kalimba", "thumb-piano", "lamellophone", "african", "world", "plucked", "lo-fi"],
        "Recorded Tanzanian kalimba (thumb piano), traditional tuning: soft plucked ostinatos for world, lo-fi and lullabies.",
      ],
      [
        "mbira",
        "Mbira dzaVadzimu",
        `${PLUCKED}/Mbira dzaVadzimu Nyamaropa, Zimbabwe, Low B.sfz`,
        null,
        ["mbira", "thumb-piano", "lamellophone", "african", "zimbabwe", "world", "buzzy"],
        "Recorded Zimbabwean mbira dzaVadzimu in Nyamaropa tuning, with its buzzing resonators: interlocking ostinatos.",
      ],
      [
        "hand-chimes",
        "Hand chimes",
        `${IDIOPHONES}/Hand Chimes.sfz`,
        [60, 97],
        ["chimes", "bells", "hand-chimes", "bright", "christmas", "film"],
        "Recorded hand chimes: pure, bell-like tones with a long ring for film, holiday and ambient music.",
      ],
    ].map(([slug, name, entry, playable, tags, description]) => ({
      id: `vcsl-mallets/${slug}`,
      name,
      entry,
      ...(playable === null ? {} : { playable }),
      roles: ["keys", "arp", "lead"],
      tags: [...tags, "acoustic", "recorded"],
      description,
    })),
  },
  {
    id: "vcsl-keys",
    name: "VCSL Harpsichords and FM Keys",
    source: "vcsl",
    tier: "optional",
    summary: "Flemish and Italian harpsichords, and a Yamaha TX81Z FM piano and clavinet-style patch.",
    instruments: [
      [
        "harpsichord",
        "Harpsichord (Flemish)",
        `${ZITHERS}/Harpsichord, Flemish - Full.sfz`,
        [29, 84],
        ["harpsichord", "baroque", "plucked", "acoustic", "classical", "recorded"],
        "Recorded Flemish harpsichord, both registers (8' and 4'): bright baroque continuo and pop-baroque color.",
      ],
      [
        "harpsichord-italian",
        "Harpsichord (Italian)",
        `${ZITHERS}/Harpsichord, Italian.sfz`,
        [29, 84],
        ["harpsichord", "baroque", "plucked", "acoustic", "classical", "recorded", "soft"],
        "Recorded Italian harpsichord: a drier, lighter single register.",
      ],
      [
        "fm-piano",
        "TX81Z FM piano",
        "Electrophones/TX81Z - FM Piano.sfz",
        [33, 96],
        ["piano", "electric", "e-piano", "fm", "dx", "80s", "synth", "pop", "ballad"],
        "Multisampled Yamaha TX81Z FM electric piano, three velocity layers: the glassy 80s ballad e-piano.",
      ],
      [
        "clavisynth",
        "TX81Z clavinet",
        "Electrophones/TX81Z - Clavisynth.sfz",
        [24, 96],
        ["clavinet", "clav", "fm", "funk", "80s", "synth", "electric"],
        "Multisampled Yamaha TX81Z clavinet patch, three velocity layers: a funky clav stand-in for riffs and comping.",
      ],
    ].map(([slug, name, entry, playable, tags, description]) => ({
      id: `vcsl-keys/${slug}`,
      name,
      entry,
      playable,
      roles: ["keys", "arp"],
      tags,
      description,
      ...(slug === "fm-piano" ? { defaultChain: "epiano", noteOffset: -12 } : {}),
    })),
  },
  {
    id: "vcsl-winds",
    name: "VCSL Folk and Reed Winds",
    source: "vcsl",
    tier: "optional",
    summary: "Tenor sax and saxello, diatonic and chromatic harmonicas, alto recorder, ocarina and didgeridoo.",
    instruments: [
      layered("vcsl-winds/tenor-sax", "VCSL tenor saxophone", {
        sustain: `${REEDS}/Tenor Saxophone - Non-Vibrato.sfz`,
        vibrato: `${REEDS}/Tenor Saxophone - Vibrato.sfz`,
        staccato: `${REEDS}/Tenor Saxophone - Staccato.sfz`,
      }, {
        playable: [44, 89],
        roles: ["lead"],
        tags: ["saxophone", "sax", "tenor", "woodwind", "reed", "recorded", "jazz", "soul", "articulations"],
        description: "Recorded tenor saxophone. Articulations: sustain (straight tone, two velocity layers), vibrato, staccato.",
      }),
      layered("vcsl-winds/saxello", "Saxello", {
        sustain: `${REEDS}/Saxello - Non-Vibrato.sfz`,
        vibrato: `${REEDS}/Saxello - Vibrato.sfz`,
        staccato: `${REEDS}/Saxello - Staccato.sfz`,
      }, {
        playable: [58, 89],
        roles: ["lead"],
        tags: ["saxophone", "saxello", "soprano", "woodwind", "reed", "recorded", "jazz", "world", "articulations"],
        description: "Recorded saxello (curved soprano saxophone). Articulations: sustain, vibrato, staccato.",
      }),
      layered("vcsl-winds/harmonica", "Blues harmonica (C)", {
        sustain: `${FREE_REEDS}/Harmonica-Hohner-Special20-C - Normal.sfz`,
        vibrato: `${FREE_REEDS}/Harmonica-Hohner-Special20-C - Vib.sfz`,
      }, {
        playable: [60, 96],
        roles: ["lead"],
        tags: ["harmonica", "blues-harp", "diatonic", "free-reed", "recorded", "blues", "folk", "country", "rock", "articulations"],
        description: "Recorded Hohner Special 20 diatonic harmonica in C. Articulations: sustain, vibrato (hand vibrato).",
      }),
      layered("vcsl-winds/harmonica-chromatic", "Chromatic harmonica", {
        sustain: `${FREE_REEDS}/Harmonica-Hohner-Super64 - Normal.sfz`,
        vibrato: `${FREE_REEDS}/Harmonica-Hohner-Super64 - Vib.sfz`,
      }, {
        playable: [48, 96],
        roles: ["lead"],
        tags: ["harmonica", "chromatic", "free-reed", "recorded", "jazz", "film", "folk", "articulations"],
        description: "Recorded Hohner Super 64 chromatic harmonica. Articulations: sustain, vibrato.",
      }),
      layered("vcsl-winds/recorder", "Alto recorder", {
        sustain: `${EDGE_BLOWN}/Baroque Alto Recorder - Sustain.sfz`,
        vibrato: `${EDGE_BLOWN}/Baroque Alto Recorder - SusVib.sfz`,
        staccato: `${EDGE_BLOWN}/Baroque Alto Recorder - Staccato.sfz`,
      }, {
        playable: [65, 91],
        roles: ["lead"],
        tags: ["recorder", "flute", "baroque", "medieval", "folk", "woodwind", "recorded", "articulations"],
        description: "Recorded baroque alto recorder. Articulations: sustain, vibrato, staccato. Folk, medieval and early-music lines.",
      }),
      layered("vcsl-winds/ocarina", "Ocarina", {
        sustain: `${EDGE_BLOWN}/Ocarina, Typical - Sus.sfz`,
        vibrato: `${EDGE_BLOWN}/Ocarina, Typical - SusVib.sfz`,
      }, {
        playable: [69, 86],
        roles: ["lead"],
        tags: ["ocarina", "flute", "vessel-flute", "folk", "game", "fantasy", "recorded", "articulations"],
        description: "Recorded ocarina, a small range (A4–D6). Articulations: sustain, vibrato. Fantasy and game melodies.",
      }),
      {
        id: "vcsl-winds/didgeridoo",
        name: "Didgeridoo phrases",
        entry: "Aerophones/Lip Aerophones/Didgeridoo.sfz",
        range: " Keys 60–61 barks, 62–66 phrases, 67 a short note, 68–70 sustained drones, 71 a tap.",
        roles: ["fx", "pad"],
        tags: ["didgeridoo", "drone", "australian", "world", "fx", "recorded"],
        description: "Recorded didgeridoo barks, rhythmic phrases and sustained drones (one note per key, unpitched).",
      },
    ],
  },
  {
    id: "vcsl-plucked",
    name: "VCSL Folk Strings",
    source: "vcsl",
    tier: "optional",
    summary: "Folk harp, strumstick and Vietnamese dan tranh.",
    instruments: [
      {
        id: "vcsl-plucked/folk-harp",
        name: "Folk harp",
        entry: "Chordophones/Composite Chordophones/Folk Harp.sfz",
        playable: [36, 93],
        roles: ["keys", "arp"],
        tags: ["harp", "folk-harp", "celtic", "plucked", "acoustic", "recorded", "folk", "fantasy"],
        description: "Recorded lever (folk) harp: warm, intimate Celtic and fantasy arpeggios.",
      },
      {
        id: "vcsl-plucked/strumstick",
        name: "Strumstick",
        entry: "Chordophones/Composite Chordophones/Strumstick.sfz",
        playable: [48, 84],
        roles: ["keys", "arp", "lead"],
        tags: ["strumstick", "dulcimer", "plucked", "acoustic", "recorded", "folk", "americana"],
        description: "Recorded strumstick (a fretted folk dulcimer), finger-picked, three velocity layers: Americana and folk picking.",
      },
      layered("vcsl-plucked/dan-tranh", "Dan tranh", {
        sustain: `${ZITHERS}/Dan Tranh - Normal.sfz`,
        tremolo: `${ZITHERS}/Dan Tranh - Tremolo.sfz`,
        vibrato: `${ZITHERS}/Dan Tranh - Vibrato.sfz`,
      }, {
        playable: [47, 84],
        roles: ["keys", "lead", "arp"],
        tags: ["dan-tranh", "zither", "vietnamese", "asian", "plucked", "world", "recorded", "articulations"],
        description: "Recorded Vietnamese dan tranh (16-string zither). Articulations: sustain, tremolo, vibrato (string bends).",
      }),
    ],
  },
  {
    id: "vcsl-hand-drums",
    name: "VCSL Hand Drums",
    source: "vcsl",
    tier: "optional",
    summary: "Congas (quinto, conga, tumba) and bongos mapped onto the tom and snare lanes.",
    instruments: [
      {
        id: "vcsl-hand-drums/congas",
        name: "Congas",
        entry: `${MEMBRANES}/Conga.sfz`,
        range: "",
        roles: ["drums"],
        tags: ["congas", "percussion", "hand-drums", "latin", "afro-cuban", "salsa", "recorded"],
        description: "Recorded congas: quinto, conga and tumba, open and muted tones. Lanes t1 quinto, t2 conga, t3 tumba (open), t4 tumba muted, s conga muted, s:rim quinto muted.",
        drumMap: { t1: { notes: [63] }, t2: { notes: [61] }, t3: { notes: [65] }, t4: { notes: [64] }, s: { notes: [60] }, "s:rim": { notes: [62] } },
      },
      {
        id: "vcsl-hand-drums/bongos",
        name: "Bongos",
        entry: `${MEMBRANES}/Bongos.sfz`,
        range: "",
        roles: ["drums"],
        tags: ["bongos", "percussion", "hand-drums", "latin", "afro-cuban", "recorded"],
        description: "Recorded bongos, high (macho) and low (hembra), open and muted. Lanes t1 high open, t2 low open, s high muted, s:rim low muted.",
        drumMap: { t1: { notes: [60] }, t2: { notes: [63] }, s: { notes: [61] }, "s:rim": { notes: [64] } },
      },
    ],
  },
  {
    id: "gogodze-phu-i",
    name: "Karoryfer Gogodze Phu I",
    source: "gogodze-phu-i",
    tier: "optional",
    summary: "Five Ghanaian bobobo drums and a cajon with snare, side and snare-off hits.",
    instruments: [{
      id: "gogodze-phu-i/bobobo",
      name: "Bobobo drums",
      entry: "Programs/Bobobo.sfz",
      range: "",
      roles: ["drums"],
      tags: ["bobobo", "percussion", "hand-drums", "african", "ghana", "world", "recorded"],
      description: "Recorded Ghanaian bobobo drums: bass, two tenors and two trebles, open and muted. Lanes k bass, t1–t4 trebles to tenors (open), s and s:rim muted trebles.",
      drumMap: { k: { notes: [36] }, t1: { notes: [45] }, t2: { notes: [43] }, t3: { notes: [40] }, t4: { notes: [38] }, s: { notes: [46] }, "s:rim": { notes: [44] } },
    }, {
      id: "gogodze-phu-i/cajon",
      name: "Cajon",
      entry: "Programs/Cajon.sfz",
      range: "",
      roles: ["drums"],
      tags: ["cajon", "percussion", "hand-drums", "acoustic", "unplugged", "flamenco", "recorded"],
      description: "Recorded cajon: bass, slaps across five strike points, side hits and snare-off tones. Lanes k bass, s slap, s:rim edge, s:side side hit, t1 and t2 snare-off tones.",
      drumMap: { k: { notes: [48] }, s: { notes: [52] }, "s:rim": { notes: [51] }, "s:side": { notes: [53] }, t1: { notes: [56] }, t2: { notes: [55] } },
    }],
  },
  {
    id: "ganjo",
    name: "Ganjo",
    source: "ganjo",
    tier: "optional",
    summary: "A six-string guitar banjo, single notes with round robins on the middle strings.",
    instruments: [{
      id: "ganjo/banjo",
      name: "Guitar banjo",
      entry: "ganjo.sfz",
      playable: [40, 72],
      tuning: STANDARD_GUITAR,
      roles: ["keys", "arp", "lead"],
      tags: ["banjo", "guitar-banjo", "plucked", "acoustic", "recorded", "folk", "bluegrass", "country", "americana"],
      description: "Recorded six-string guitar banjo (guitar tuning): bright, twangy picking and strums for folk, bluegrass and Americana.",
    }],
  },
];
