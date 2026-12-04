import { SFX_LIBRARY_PACK_BY_CATEGORY, SFX_LIBRARY_PREFIX } from "@/Application/Content/Config/SfxLibraryConfig";

import type { SoundShelfChild } from "../Interfaces/SoundShelfChild";
import type { SoundShelfRule } from "../Interfaces/SoundShelfRule";

const SYNTH_TIERS = [3, 4];

const SFX_CATEGORIES: readonly SoundShelfChild[] = Object.keys(SFX_LIBRARY_PACK_BY_CATEGORY).map((category) => ({
  id: category,
  title: `Recorded ${category} one-shots`,
  idPrefixes: [`${SFX_LIBRARY_PREFIX}${category}/`],
}));

export const SOUND_SHELVES: readonly SoundShelfRule[] = [
  {
    id: "drums",
    title: "Drums and percussion",
    claims: { kit: true },
    match: { words: ["taiko", "woodblock", "agogo", "tom", "cymbal"] },
    children: [
      { id: "single", title: "Single percussion instruments (not kits)", kit: false },
      { id: "hand-percussion", title: "Hand percussion", words: ["hand-drums", "congas", "bongos", "cajon"] },
      { id: "orchestral", title: "Orchestral percussion", words: ["orchestral", "concert"] },
      { id: "acoustic", title: "Acoustic kits", words: ["acoustic", "brushes", "brush"] },
      { id: "electronic", title: "Electronic kits" },
    ],
  },
  {
    id: "keys",
    title: "Keyboards",
    match: {
      words: ["piano", "grand", "e-piano", "electric-piano", "electric-grand", "wurlitzer", "wurli", "pianet", "cp80", "tine", "rhodes", "organ", "accordion", "harpsichord", "clav", "clavinet"],
    },
    children: [
      { id: "electric-pianos", title: "Electric pianos", words: ["e-piano", "electric-piano", "electric-grand", "wurlitzer", "wurli", "pianet", "cp80", "tine", "rhodes"] },
      { id: "organs", title: "Organs and accordions", words: ["organ", "accordion"] },
      { id: "clavinets-harpsichords", title: "Clavinets and harpsichords", words: ["harpsichord", "clav", "clavinet"] },
      { id: "pianos", title: "Pianos" },
    ],
  },
  {
    id: "brass",
    title: "Brass",
    match: { words: ["brass", "trumpet", "trombone", "tuba", "french-horn", "horn", "horns"] },
    children: [
      { id: "synth", title: "Synth brass", tiers: SYNTH_TIERS },
      { id: "orchestral", title: "Orchestral brass", words: ["orchestral"] },
      { id: "solo", title: "Solo and band brass" },
    ],
  },
  {
    id: "winds",
    title: "Woodwinds and reeds",
    match: {
      words: [
        "woodwind",
        "saxophone",
        "sax",
        "flute",
        "clarinet",
        "oboe",
        "bassoon",
        "piccolo",
        "recorder",
        "ocarina",
        "pan-pipe",
        "pan-flute",
        "harmonica",
        "free-reed",
        "reed",
        "pipe",
        "whistle",
        "shakuhachi",
        "shanai",
        "bagpipe",
        "didgeridoo",
      ],
    },
    children: [
      { id: "saxophones", title: "Saxophones", words: ["saxophone", "sax", "saxello"] },
      { id: "flutes", title: "Flutes and whistles", words: ["flute", "piccolo", "recorder", "ocarina", "pan-pipe", "pan-flute", "pipe", "whistle", "shakuhachi"] },
      { id: "harmonicas", title: "Harmonicas", words: ["harmonica"] },
      { id: "reeds", title: "Clarinets, oboes, bassoons and other reeds" },
    ],
  },
  {
    id: "voices",
    title: "Choirs and voices",
    match: { words: ["choir", "voices", "voice", "aahs", "oohs"] },
    children: [{ id: "voices", title: "Choirs and voices" }],
  },
  {
    id: "mallets",
    title: "Mallets and bells",
    match: {
      words: [
        "mallet",
        "marimba",
        "vibraphone",
        "vibes",
        "xylophone",
        "glockenspiel",
        "bell",
        "bells",
        "chimes",
        "celesta",
        "music-box",
        "steel-drum",
        "steel-drums",
        "steelpan",
        "caribbean",
        "balafon",
        "hang",
        "handpan",
        "singing-bowl",
        "tubular-bells",
        "timpani",
        "chromatic-percussion",
      ],
    },
    children: [
      { id: "bells", title: "Bells, chimes and music boxes", words: ["bell", "bells", "chimes", "tubular-bells", "celesta", "music-box", "glockenspiel", "singing-bowl"] },
      { id: "mallets", title: "Marimbas, vibraphones, steel drums and timpani" },
    ],
  },
  {
    id: "strings",
    title: "Bowed strings",
    match: { words: ["strings", "violin", "violins", "viola", "violas", "cello", "cellos", "bowed", "fiddle"] },
    children: [
      { id: "synth", title: "Synth strings", tiers: SYNTH_TIERS },
      { id: "solo", title: "Solo strings", words: ["solo", "solo-violin", "fiddle"] },
      { id: "ensembles", title: "String sections" },
    ],
  },
  {
    id: "basses",
    title: "Basses",
    match: { words: ["bass-guitar", "bass-vi", "double-bass", "upright", "contrabass", "fm-bass", "synth-bass"], primaryRoles: ["bass"] },
    children: [
      { id: "upright", title: "Upright and acoustic basses", words: ["double-bass", "upright", "contrabass", "pizzicato"] },
      { id: "synth", title: "Synth basses", tiers: SYNTH_TIERS, words: ["synth-bass", "electronic"] },
      { id: "electric", title: "Electric basses" },
    ],
  },
  {
    id: "guitars",
    title: "Guitars, mandolins and banjos",
    match: { words: ["guitar", "banjo", "nylon", "mandolin"] },
    children: [
      { id: "electric", title: "Electric guitars", words: ["electric", "di"] },
      { id: "acoustic", title: "Acoustic guitars, mandolins and banjos" },
    ],
  },
  {
    id: "plucked",
    title: "Harps, zithers and world plucked",
    match: { words: ["harp", "folk-harp", "zither", "dan-tranh", "koto", "sitar", "dulcimer", "strumstick", "kalimba", "mbira", "lamellophone", "lute", "shamisen", "ethnic", "plucked"] },
    children: [
      { id: "harps", title: "Harps", words: ["harp", "folk-harp"] },
      { id: "thumb-pianos", title: "Kalimbas and mbiras", words: ["kalimba", "mbira", "lamellophone", "thumb-piano"] },
      { id: "world", title: "Zithers, sitars, dulcimers and other plucked" },
    ],
  },
  {
    id: "sfx",
    title: "Sound effects",
    claims: { oneShot: true, idPrefixes: ["sfx/", "fx/"], words: ["sound-effects"] },
    match: { primaryRoles: ["fx"] },
    children: [...SFX_CATEGORIES, { id: "effects", title: "Built-in effects: risers, drops, hits, game sounds and textures" }],
  },
  {
    id: "synths",
    title: "Synths",
    match: {},
    children: [
      { id: "pads", title: "Pads and drones", primaryRoles: ["pad"] },
      { id: "leads", title: "Leads", primaryRoles: ["lead", "melody"] },
      { id: "keys", title: "Synth keys and plucks", primaryRoles: ["keys"] },
      { id: "arps", title: "Arps and sequences", primaryRoles: ["arp"] },
      { id: "basses", title: "Synth basses", primaryRoles: ["bass"] },
      { id: "other", title: "Other synths" },
    ],
  },
];
