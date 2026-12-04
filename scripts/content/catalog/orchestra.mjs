import { gmDrumMap } from "../drum-lanes.mjs";

const families = [
  ["vsco-woodwinds", "VSCO Woodwinds", ["lead", "keys"], "woodwind", [
    ["Bassoon", "bassoon", "Bassoon", { sustain: "Sus", vibrato: "Vib", staccato: "Stac" }],
    ["Clarinet", "clarinet", "Clarinet", { sustain: "Sus", staccato: "Stac" }],
    ["Flute", "flute", "Flute", { sustain: "SusNV", vibrato: "SusVib", expressive: "ExpVib", staccato: "Stac" }],
    ["Oboe", "oboe", "Oboe", { sustain: "SusNV", vibrato: "SusVib", staccato: "Stac" }],
    ["Piccolo", "piccolo", "Piccolo", { sustain: "Sus", staccato: "Stac" }],
  ]],
  ["vsco-brass", "VSCO Brass", ["lead", "keys"], "brass", [
    ["FHorn", "french-horn", "French horn", { sustain: "Sus", staccato: "Stac", "con-sordino": "Mute" }],
    ["Trombone", "trombone", "Trombone", { sustain: "Sus", vibrato: "Vib", staccato: "Stac" }],
    ["Trumpet", "trumpet", "Trumpet", { sustain: "Sus", vibrato: "SusVib", staccato: "Stac", "harmon-mute": "HarmonMuteSus", "straight-mute": "StraightMuteSus" }],
    ["Tuba", "tuba", "Tuba", { sustain: "Sus", staccato: "Stac" }],
  ]],
  ["vsco-strings", "VSCO Strings", ["keys", "pad", "lead"], "strings", [
    ["SViolin", "solo-violin", "Solo violin", { sustain: "Vib", pizzicato: "Pizz", spiccato: "Spic", tremolo: "Trem" }],
    ["ViolinEns", "violins", "Violin ensemble", { sustain: "SusVib", pizzicato: "Pizz", spiccato: "Spic", tremolo: "Trem" }],
    ["ViolaEns", "violas", "Viola ensemble", { sustain: "SusVib", pizzicato: "Pizz", spiccato: "Spic", tremolo: "Trem" }],
    ["CelloEns", "cellos", "Cello ensemble", { sustain: "SusVib", pizzicato: "Pizz", spiccato: "Spic", tremolo: "Trem" }],
    ["Contrabass", "double-bass", "Double bass", { sustain: "SusNV", vibrato: "SusVB", pizzicato: "Pizz", spiccato: "Spic", tremolo: "Trem" }],
  ]],
];

const SECTION_SUMMARIES = {
  "vsco-woodwinds": "Bassoon, clarinet, flute, oboe and piccolo with sustain, vibrato and staccato.",
  "vsco-brass": "French horn, trombone, trumpet and tuba with sustain, staccato and mutes.",
  "vsco-strings": "Solo violin and violin, viola, cello and double-bass sections with pizzicato, spiccato and tremolo.",
};

const SECTION_PACKS = families.map(([id, name, roles, family, instruments]) => ({
  id,
  name,
  source: "orchestra",
  tier: "recommended",
  summary: SECTION_SUMMARIES[id],
  instruments: instruments.map(([prefix, slug, title, variants]) => {
    const names = Object.keys(variants);

    return {
      id: `${id}/${slug}`,
      name: title,
      articulations: Object.fromEntries(names.map((articulation) => [articulation, { entry: `${prefix}${variants[articulation]}.sfz` }])),
      defaultArticulation: names[0],
      roles: slug === "double-bass" || slug === "cellos" ? [...roles, "bass"] : roles,
      tags: [family, slug, "acoustic", "orchestral", "articulations", ...title.toLowerCase().split(" ")],
      description: `Recorded ${title.toLowerCase()}. Articulations: ${names.join(", ")} (default ${names[0]}); switch per note, clip or track.`,
    };
  }),
}));

export const ORCHESTRA_PACKS = [
  ...SECTION_PACKS,
  {
    id: "vsco-keys",
    name: "VSCO Keys and Harp",
    source: "orchestra",
    tier: "optional",
    summary: "Upright piano, quiet and loud pipe organ and concert harp from VSCO 2 CE.",
    instruments: [
      ["upright-piano", "Upright piano", "UprightPiano.sfz", ["piano", "upright"]],
      ["organ-quiet", "Pipe organ (quiet)", "OrganQuiet.sfz", ["organ", "pipe", "quiet"]],
      ["organ-loud", "Pipe organ (loud)", "OrganLoud.sfz", ["organ", "pipe", "loud"]],
      ["harp", "Concert harp", "Harp.sfz", ["harp", "plucked"]],
    ].map(([slug, name, entry, tags]) => ({
      id: `vsco-keys/${slug}`,
      name,
      entry,
      roles: ["keys", "arp"],
      tags: [...tags, "acoustic"],
      description: `Recorded ${name.toLowerCase()}, natural attack and release.`,
    })),
  },
  {
    id: "vsco-percussion",
    name: "VSCO Orchestral Percussion",
    source: "orchestra",
    tier: "optional",
    summary: "Glockenspiel, marimba, xylophone, tubular bells, timpani and a GM-style percussion kit.",
    instruments: [
      ["glockenspiel", "Glockenspiel.sfz"],
      ["marimba", "Marimba.sfz"],
      ["xylophone", "Xylophone.sfz"],
      ["tubular-bells", "TubularBells.sfz"],
      ["timpani", "Timpani.sfz"],
      ["timpani-rolls", "TimpaniRolls.sfz"],
      ["gm-percussion", "GM-StylePerc.sfz"],
    ].map(([slug, entry]) => ({
      id: `vsco-percussion/${slug}`,
      name: `VSCO ${slug.replaceAll("-", " ")}`,
      entry,
      roles: slug.includes("timpani") || slug === "gm-percussion" ? ["drums", "keys"] : ["keys", "arp"],
      ...(slug === "gm-percussion" ? { drumMap: gmDrumMap([35, 36, 37, 38, 39, 40, 41, 42, 46, 47, 48, 49, 50, 51, 53, 54, 55, 56, 59, 70]) } : {}),
      tags: [slug, "percussion", "mallet", "acoustic", "orchestral"],
      description: `Recorded ${slug.replaceAll("-", " ")}.${
        slug === "gm-percussion" ? " General MIDI percussion mapping; use drum patterns." : " Pitched orchestral percussion; use notes in the playable range."
      }`,
    })),
  },
  {
    id: "bigcat-cello",
    name: "Karoryfer x bigcat Cello",
    source: "cello",
    tier: "optional",
    summary: "A solo cello with sustain, marcato, staccato and pizzicato.",
    instruments: [{
      id: "bigcat-cello/cello",
      name: "Solo cello",
      entry: "Programs/01- Bowed (velocity layer).sfz",
      articulations: {
        sustain: { cc: { controller: 107, value: 0 } },
        marcato: { cc: { controller: 107, value: 32 } },
        staccato: { cc: { controller: 107, value: 72 } },
        pizzicato: { entry: "Programs/03- Plucked.sfz", cc: { controller: 107, value: 0 } },
      },
      defaultArticulation: "sustain",
      range: " Play MIDI 36–77; 84 and up are harmonics and noises.",
      playable: [36, 77],
      tuning: [36, 43, 50, 57],
      roles: ["lead", "keys", "pad", "bass"],
      tags: ["cello", "strings", "solo", "acoustic", "orchestral", "recorded", "cinematic", "chamber", "articulations"],
      description: "Recorded solo cello. Articulations: sustain (bowed), marcato, staccato, pizzicato. Velocity layers and round robins.",
    }],
  },
];
