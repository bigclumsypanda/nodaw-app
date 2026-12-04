import type { Instrument } from "@/Application/Instruments/Types/Instrument";

import { INSTRUMENT_KIND_GLYPHS } from "../../Plugins/Config/InstrumentKindGlyphs";
import type { InstrumentGlyph } from "../../Plugins/Interfaces/InstrumentGlyph";

const VIOLIN_PATHS = INSTRUMENT_KIND_GLYPHS["orchestral-strings"].layers[0].paths;

const DOUBLE_BASS: InstrumentGlyph = {
  layers: [{
    paths: [
      "M12 8.5c-2.8 0-4.2 1.4-4.2 3 0 1.2 1 1.8 1 2.8S7 15.9 7 18c0 2.4 2.2 4 5 4s5-1.6 5-4c0-2.1-1.8-2.7-1.8-3.7s1-1.6 1-2.8c0-1.6-1.4-3-4.2-3z",
      "M12 1.5v15",
      "M12 1.5a1 1 0 1 1 1 1",
      "M9.8 16v2",
      "M14.2 16v2",
    ],
  }],
};

export const INSTRUMENT_GLYPHS = {
  "grand-piano": INSTRUMENT_KIND_GLYPHS.piano,
  "upright-piano": { layers: [{ paths: ["M5 3h14v9H5z", "M3 12h18v3H3z", "M8 6h8", "M5 15v6", "M19 15v6", "M7 12v1.5", "M10 12v1.5", "M14 12v1.5", "M17 12v1.5"] }] },
  harpsichord: { layers: [{ paths: ["M2 11h20l-5 3H2z", "M2 11 9 4", "M2 12.5h4", "M4 14v6", "M14 14v6", "M4 17h10"] }] },
  celesta: {
    layers: [{
      paths: ["M5 4h14v8H5z", "M3 12h18v3H3z", "M5 15v6", "M19 15v6", "M12 5.5l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8z"],
    }],
  },
  "electric-piano": INSTRUMENT_KIND_GLYPHS.epiano,
  clavinet: { layers: [{ paths: ["M3 8h18v6H3z", "M3 11h18", "M6.5 11v3", "M10 11v3", "M14 11v3", "M17.5 11v3", "M5 14v6", "M19 14v6", "M5 9.5h.01"] }] },
  organ: INSTRUMENT_KIND_GLYPHS.organ,
  "electric-organ": {
    layers: [{
      paths: ["M3 9h18v4H3z", "M4 13h16v2.5H4z", "M5 15.5V21", "M19 15.5V21", "M7.5 4v5", "M10.5 6v3", "M13.5 3v6", "M16.5 5v4"],
    }],
  },
  accordion: {
    layers: [{
      paths: [
        "M2.5 5h4v14h-4z",
        "M17.5 5h4v14h-4z",
        "M6.5 6.5 9 5l2.5 1.5L14 5l2.5 1.5h1",
        "M6.5 17.5 9 19l2.5-1.5L14 19l2.5-1.5h1",
        "M9 5v14",
        "M14 5v14",
        "M4.5 8.5h.01",
        "M4.5 12h.01",
        "M4.5 15.5h.01",
      ],
    }],
  },
  synth: INSTRUMENT_KIND_GLYPHS["synth-poly"],
  arpeggio: { layers: [{ paths: ["M3 20h4v-4h4v-4h4V8h3", "M18 5.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0", "M21 5.5V2"] }] },
  "synth-bass": INSTRUMENT_KIND_GLYPHS["synth-bass"],
  "synth-lead": INSTRUMENT_KIND_GLYPHS["synth-lead"],
  pad: INSTRUMENT_KIND_GLYPHS.pad,
  drone: { layers: [{ paths: ["M2 10c3.3-4 6.7-4 10 0s6.7 4 10 0", "M2 16h20", "M2 20h20"] }] },
  violin: INSTRUMENT_KIND_GLYPHS["orchestral-strings"],
  viola: INSTRUMENT_KIND_GLYPHS["orchestral-strings"],
  cello: {
    layers: [{
      paths: [
        "M12 7c-2.4 0-3.8 1.1-3.8 2.8 0 1.1.9 1.6.9 2.6S7.5 14 7.5 16c0 2.5 2 4.3 4.5 4.3s4.5-1.8 4.5-4.3c0-2-1.6-2.6-1.6-3.6s.9-1.5.9-2.6C15.8 8.1 14.4 7 12 7z",
        "M12 2v12",
        "M12 2a1 1 0 1 1 1 1",
        "M10 13v2",
        "M14 13v2",
        "M12 20.3V23",
      ],
    }],
  },
  "double-bass": DOUBLE_BASS,
  "string-section": {
    layers: [{ rotate: 35, paths: [...VIOLIN_PATHS, "M18.3 4v15", "M19.6 5v13", "M18.3 4h1.3", "M18.3 19h1.3"] }],
  },
  harp: { layers: [{ paths: ["M6 3v18h2.5", "M6 3c3 0 5 3 9 3s4 1 4 3", "M19 9 8.5 21", "M9 4.4v15.5", "M12 5.6v11", "M15 6v7.4"] }] },
  trumpet: INSTRUMENT_KIND_GLYPHS.brass,
  trombone: { layers: [{ paths: ["M2 5v8l6-3.2V8.2z", "M8 8.5h11.5a1.5 1.5 0 0 1 0 3H10", "M10 11.5v5h10", "M20 15v3", "M14 8.5v3"] }] },
  "french-horn": {
    layers: [{
      paths: ["M5 11a6 6 0 1 0 12 0a6 6 0 1 0-12 0", "M8 11a3 3 0 1 0 6 0a3 3 0 1 0-6 0", "M15.2 15.2 18 21.5l3.5-3.5z", "M5 11H2"],
    }],
  },
  tuba: { layers: [{ paths: ["M6.5 2.5h11", "M7.5 2.5l3 7h3l3-7", "M7.5 15.5a4.5 5 0 1 0 9 0a4.5 5 0 1 0-9 0", "M10 13.5h4", "M10 16h4", "M16.5 15.5H20"] }] },
  "brass-section": INSTRUMENT_KIND_GLYPHS.brass,
  flute: {
    layers: [{
      rotate: -30,
      paths: ["M1.5 10.8h21v2.4h-21z", "M5 10.8V9.5h2v1.3", "M10 12h.01", "M12.5 12h.01", "M15 12h.01", "M17.5 12h.01", "M20 12h.01"],
    }],
  },
  clarinet: INSTRUMENT_KIND_GLYPHS.woodwinds,
  oboe: {
    layers: [{
      rotate: 35,
      paths: ["M11.6 1.5h.8v3h-.8z", "M11 4.5h2l.5 14h-3z", "M10.5 18.5 9 22h6l-1.5-3.5", "M12 8h.01", "M12 10.5h.01", "M12 13h.01", "M12 15.5h.01"],
    }],
  },
  bassoon: {
    layers: [{
      rotate: 20,
      paths: ["M10 5h4v17h-4z", "M10 10c-3 0-4.5-2-4.5-5V2.5", "M12 8h.01", "M12 11h.01", "M12 14h.01", "M12 17h.01"],
    }],
  },
  saxophone: {
    layers: [{
      paths: ["M5 3.5 9 5", "M9 5c1.3.6 2 1.6 2 3v8.5a3.5 3.5 0 0 0 7 0V13", "M15.5 9.5h5l-1.5 3.5h-2z", "M13.5 9h.01", "M13.5 11.5h.01", "M13.5 14h.01"],
    }],
  },
  recorder: {
    layers: [{
      rotate: 30,
      paths: ["M10.5 2h3l-.5 3h-2z", "M11 5h2v14.5l.8 2.5h-3.6l.8-2.5z", "M11.6 6.5h.8", "M12 9.5h.01", "M12 12h.01", "M12 14.5h.01", "M12 17h.01"],
    }],
  },
  "pan-flute": { layers: [{ paths: ["M3 4h3v7H3z", "M6 4h3v9H6z", "M9 4h3v11H9z", "M12 4h3v13h-3z", "M15 4h3v15h-3z", "M18 4h3v17h-3z", "M3 7h18"] }] },
  harmonica: { layers: [{ paths: ["M2 8h20v8H2z", "M3 6.5h18", "M3 17.5h18", "M5 12h.01", "M8 12h.01", "M11 12h.01", "M14 12h.01", "M17 12h.01", "M20 12h.01"] }] },
  woodwinds: INSTRUMENT_KIND_GLYPHS.woodwinds,
  xylophone: INSTRUMENT_KIND_GLYPHS.mallets,
  marimba: { layers: [{ paths: ["M3 4h3v7H3z", "M7.5 4h3v6h-3z", "M12 4h3v5h-3z", "M16.5 4h3v4h-3z", "M4.5 11v9", "M9 10v8", "M13.5 9v7", "M18 8v6", "M2 20h20"] }] },
  vibraphone: {
    layers: [{
      paths: [
        "M3.5 3h3v7h-3z",
        "M8 3h3v6H8z",
        "M12.5 3h3v5h-3z",
        "M17 3h3v4h-3z",
        "M3.75 13a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0",
        "M8.25 13a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0",
        "M12.75 13a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0",
        "M17.25 13a1.25 1.25 0 1 0 2.5 0a1.25 1.25 0 1 0-2.5 0",
        "M2 17h20",
        "M5 17v4",
        "M19 17v4",
      ],
    }],
  },
  glockenspiel: {
    layers: [{
      paths: ["M2 6h20v13H2z", "M5 9h14", "M6 12h12", "M7 15h10", "M17.5 1.5l-3 6", "M17 2a1.4 1.4 0 1 0 2.8 0a1.4 1.4 0 1 0-2.8 0"],
    }],
  },
  bells: { layers: [{ paths: ["M5 17.5h14", "M7 17.5c0-3 .5-5 .5-7a4.5 4.5 0 0 1 9 0c0 2 .5 4 .5 7", "M12 3.5V6", "M10.5 20a1.5 1.5 0 0 0 3 0"] }] },
  "music-box": {
    layers: [{
      paths: ["M3 11h14v9H3z", "M3 11 5 5h14l-2 6", "M17 15.5h3V19", "M20 19h1.5", "M6 14v3", "M8.5 14v3", "M11 14v3", "M13.5 14v3"],
    }],
  },
  kalimba: {
    layers: [{
      paths: ["M5 3h14a1 1 0 0 1 1 1v15a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V4a1 1 0 0 1 1-1z", "M4 9h16", "M7 9V5.5", "M9.5 9V5", "M12 9V4.5", "M14.5 9V5", "M17 9V5.5", "M12 15.5h.01"],
    }],
  },
  "acoustic-guitar": INSTRUMENT_KIND_GLYPHS.guitar,
  "electric-guitar": {
    layers: [{
      rotate: -35,
      paths: [
        "M11 13 9.3 10.6c-.4-.5-1.2-.4-1.4.2C7.4 12.4 6.5 14 6.5 16.8c0 3 2.5 5.2 5.5 5.2s5.5-2.2 5.5-5c0-2-1-3.3-1.6-4.5-.3-.6-1-.6-1.3-.1L13 13",
        "M11 13V5.5h2V13",
        "M11 5.5 10.5 2h2.8L13 5.5",
        "M10 15.5h4",
        "M10 18h4",
      ],
    }],
  },
  banjo: { layers: [{ paths: ["M7 16a5 5 0 1 0 10 0a5 5 0 1 0-10 0", "M11 11.1V3.5h2v7.6", "M10.5 3.5 11 1.5h2l.5 2", "M10.5 17.5h3", "M12 16v3"] }] },
  mandolin: {
    layers: [{
      rotate: 30,
      paths: ["M12 10c-3 0-5 2.8-5 6s2.2 6 5 6 5-2.8 5-6-2-6-5-6z", "M11 15a1 1 0 1 0 2 0a1 1 0 1 0-2 0", "M12 10V3.5", "M10.8 1.5h2.4v2h-2.4z", "M10.5 19h3"],
    }],
  },
  ukulele: {
    layers: [{
      rotate: 30,
      paths: [
        "M12 11c-1.7 0-2.8.9-2.8 2.2 0 .7.4 1.1.4 1.7s-1.4 1.2-1.4 2.8c0 2.1 1.7 3.6 3.8 3.6s3.8-1.5 3.8-3.6c0-1.6-1.4-2.1-1.4-2.8s.4-1 .4-1.7c0-1.3-1.1-2.2-2.8-2.2z",
        "M11 15.3a1 1 0 1 0 2 0a1 1 0 1 0-2 0",
        "M12 11V5.5",
        "M11 3h2v2.5h-2z",
        "M10.8 18.8h2.4",
      ],
    }],
  },
  "electric-bass": INSTRUMENT_KIND_GLYPHS["bass-guitar"],
  "upright-bass": DOUBLE_BASS,
  "drum-kit": {
    layers: [{
      paths: ["M3.5 15.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0", "M7 15.5a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "M15 9h6v4.5h-6z", "M18 13.5V21", "M1.5 5.5h8", "M5.5 5.5V10"],
    }],
  },
  snare: INSTRUMENT_KIND_GLYPHS["drums-acoustic"],
  kick: { layers: [{ paths: ["M4.5 11.5a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0", "M9.5 11.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0", "M6 18 4 22", "M18 18l2 4"] }] },
  tom: {
    layers: [{
      paths: [
        "M2.5 7.5a4.5 1.6 0 1 0 9 0a4.5 1.6 0 1 0-9 0",
        "M2.5 7.5v5c0 .9 2 1.6 4.5 1.6s4.5-.7 4.5-1.6v-5",
        "M12.5 11.5a4.5 1.6 0 1 0 9 0a4.5 1.6 0 1 0-9 0",
        "M12.5 11.5v6c0 .9 2 1.6 4.5 1.6s4.5-.7 4.5-1.6v-6",
        "M7 14.1V21",
        "M17 19.1V22",
      ],
    }],
  },
  cymbal: { layers: [{ paths: ["M3 8.5Q12 5 21 8.5z", "M3 11Q12 14.5 21 11z", "M12 2.5v4", "M12 12.8V21", "M8.5 21.5l3.5-3 3.5 3"] }] },
  timpani: {
    layers: [{
      paths: ["M3 8c0-1.1 4-2 9-2s9 .9 9 2-4 2-9 2-9-.9-9-2z", "M3 8c0 5 4 9 9 9s9-4 9-9", "M7 15.5 5 21", "M17 15.5l2 5.5", "M12 17v4"],
    }],
  },
  "drum-machine": INSTRUMENT_KIND_GLYPHS["drums-electronic"],
  sitar: INSTRUMENT_KIND_GLYPHS.world,
  koto: { layers: [{ rotate: -25, paths: ["M1.5 8.5h21v7h-21z", "M3 12h18", "M5.5 15.5 7 12l1.5 3.5", "M11 15.5l1.5-3.5 1.5 3.5", "M16.5 15.5 18 12l1.5 3.5"] }] },
  lute: {
    layers: [{
      rotate: 30,
      paths: ["M12 8c-3.6 0-6 3.3-6 7.3S8.7 22 12 22s6-2.7 6-6.7S15.6 8 12 8z", "M10.5 14a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0", "M12 8V4", "M12 4l3-2.5", "M10.5 18.5h3"],
    }],
  },
  erhu: { layers: [{ paths: ["M12 2v15", "M12 4h2.5", "M12 7h2.5", "M9 17h6v4.5H9z", "M3 16 21 12"] }] },
  handpan: {
    layers: [{
      paths: [
        "M2 12c0-2.8 4.5-5 10-5s10 2.2 10 5-4.5 5-10 5-10-2.2-10-5z",
        "M9.5 11.5a2.5 1.5 0 1 0 5 0a2.5 1.5 0 1 0-5 0",
        "M5.5 12.5h.01",
        "M18.5 12.5h.01",
        "M8 15h.01",
        "M16 15h.01",
        "M12 15.5h.01",
      ],
    }],
  },
  steelpan: {
    layers: [{
      paths: ["M3 7a9 3 0 1 0 18 0a9 3 0 1 0-18 0", "M3 7v4c0 1.7 4 3 9 3s9-1.3 9-3V7", "M9 7h.01", "M15 7h.01", "M12 6h.01", "M12 8h.01", "M7 13.5 5 21", "M17 13.5l2 7.5"],
    }],
  },
  tabla: {
    layers: [{
      paths: ["M2.5 13a4.5 2 0 1 0 9 0a4.5 2 0 1 0-9 0", "M2.5 13c0 4.5 2 8 4.5 8s4.5-3.5 4.5-8", "M13.5 9a3.5 1.5 0 1 0 7 0a3.5 1.5 0 1 0-7 0", "M13.5 9l.5 11.5h6l.5-11.5", "M17 9h.01"],
    }],
  },
  "hand-drum": {
    layers: [{
      paths: ["M6 5c0-1.1 2.7-2 6-2s6 .9 6 2-2.7 2-6 2-6-.9-6-2z", "M6 5c0 4 3 6 4 7v6l-2 3.5h8L14 18v-6c1-1 4-3 4-7", "M8 9.5l3 2.5", "M16 9.5l-3 2.5"],
    }],
  },
  cajon: { layers: [{ paths: ["M5 6h11v15H5z", "M16 6l3-3v15l-3 3", "M5 6l3-3h11", "M8.5 15a2 2 0 1 0 4 0a2 2 0 1 0-4 0"] }] },
  shaker: { layers: [{ paths: ["M4.5 7.5a3 3.5 0 1 0 6 0a3 3.5 0 1 0-6 0", "M8 11l2.5 10", "M13.5 7.5a3 3.5 0 1 0 6 0a3 3.5 0 1 0-6 0", "M16 11l-2.5 10"] }] },
  tambourine: {
    layers: [{ paths: ["M4 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0", "M11 2.5h2v3h-2z", "M18.5 11h3v2h-3z", "M11 18.5h2v3h-2z", "M2.5 11h3v2h-3z"] }],
  },
  percussion: { layers: [{ paths: ["M13.2 6.6 20.5 19.5h-17L12 4.5", "M12 4.5v-3", "M14.5 15l6.5-7"] }] },
  gong: { layers: [{ paths: ["M3 21V3h18v18", "M9 3v3.5", "M15 3v3.5", "M6.5 12.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0-11 0", "M10.5 12.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0"] }] },
  didgeridoo: { layers: [{ rotate: 45, paths: ["M10.8 1.5h2.4l1.3 21h-5z", "M10.6 7h2.8", "M10.3 15h3.4"] }] },
  bagpipes: { layers: [{ paths: ["M4 13c0-3 2.5-5 6-5s6 2 6 5-2.5 6-6 6-6-3-6-6z", "M10 8l3-6", "M13 8.5 17 3", "M15 10.5l6-5", "M8 18.5 6.5 22", "M4.5 11 2 8"] }] },
  ocarina: {
    layers: [{
      paths: ["M3 13c0-3.5 3.5-6 9-6 4 0 9 2 9 5 0 2.5-3 4-6 4H9c-3.3 0-6-1-6-3z", "M18 8.5l2.5-2.5", "M8 11h.01", "M11 10.5h.01", "M14 11h.01", "M10 14h.01"],
    }],
  },
  world: INSTRUMENT_KIND_GLYPHS.world,
  choir: {
    layers: [{
      paths: [
        "M4 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
        "M16 8a2 2 0 1 0 4 0a2 2 0 1 0-4 0",
        "M9.5 10.5a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
        "M2 17c0-2.5 1.8-4 4-4",
        "M22 17c0-2.5-1.8-4-4-4",
        "M7 21c0-3 2.2-5 5-5s5 2 5 5",
      ],
    }],
  },
  voice: { layers: [{ paths: ["M9 2.5h6v9.5a3 3 0 0 1-6 0z", "M5.5 11a6.5 6.5 0 0 0 13 0", "M12 17.5V21", "M8.5 21h7"] }] },
  "sound-effect": INSTRUMENT_KIND_GLYPHS.fx,
  riser: { layers: [{ paths: ["M3 20c8 0 12-5 15-15", "M14 5h4.5v4.5", "M3 20h18"] }] },
  impact: { layers: [{ paths: ["M12 2.5l2 5.2 5.3-2-2 5.3 5.2 2-5.2 2 2 5.3-5.3-2-2 5.2-2-5.2-5.3 2 2-5.3-5.2-2 5.2-2-2-5.3 5.3 2z"] }] },
  ambience: { layers: [{ paths: ["M3 8h10a3 3 0 1 0-3-3", "M3 12h15a3 3 0 1 1-3 3", "M3 16h7"] }] },
} as const satisfies Record<Instrument, InstrumentGlyph>;
