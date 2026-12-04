import { ARTICULATION_SHAPES } from "./ArticulationShapes";

// Mirrored by `ARTICULATION_NAMES` in src-tauri/src/content/manifest/articulations.rs.
export const PLAYING_TECHNIQUES = [
  "sustain",
  "vibrato",
  "expressive",
  "pizzicato",
  "spiccato",
  "tremolo",
  "harmonic",
  "palm-mute",
  "dead-note",
  "slide",
  "hammer-on",
  "arco",
  "con-sordino",
  "harmon-mute",
  "straight-mute",
  "staccatissimo",
  "growl",
  "subtone",
  "col-legno",
  "sul-ponticello",
  "sul-tasto",
  "flautando",
  "trill",
  "flutter",
  "bartok-pizzicato",
  "portato",
  "sforzando",
  "fall",
  "rip",
  "reverse",
] as const;

export const ARTICULATION_NAMES: readonly string[] = [...Object.keys(ARTICULATION_SHAPES), ...PLAYING_TECHNIQUES];
