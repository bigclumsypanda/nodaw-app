import type { InstrumentChainSpec } from "../Interfaces/InstrumentChainSpec";
import { AIRWINDOWS_KIND, CHORUS_KIND, COMPRESSOR_KIND, DELAY_KIND, REVERB_KIND, TREMOLO_KIND } from "./DefaultMixChainConfig";
import { GATE_KIND } from "./SoundShapingConfig";

// Chain ids are mirrored by `INSTRUMENT_CHAIN_IDS` in `src-tauri/src/content/manifest.rs`.
export const INSTRUMENT_CHAIN_IDS = [
  "guitar-clean",
  "guitar-crunch",
  "guitar-lead",
  "guitar-high-gain",
  "bass-di",
  "bass-amp",
  "epiano",
  "tape-keys",
  "pad-lush",
  "pluck-room",
  "lead-delay",
  "synth-bass",
] as const;

export type InstrumentChainId = typeof INSTRUMENT_CHAIN_IDS[number];

export const NO_INSTRUMENT_CHAIN = "none";

const PICKING_COMPRESSOR = { thresholdDb: -24, ratio: 3, attackMs: 10, releaseMs: 140, kneeDb: 6, makeupDb: 4, mix: 1, sidechain: null };
const BASS_COMPRESSOR = { thresholdDb: -24, ratio: 4, attackMs: 15, releaseMs: 180, kneeDb: 6, makeupDb: 5, mix: 1, sidechain: null };

export const INSTRUMENT_CHAINS: Readonly<Record<InstrumentChainId, InstrumentChainSpec>> = {
  "guitar-clean": {
    description: "Clean amp and cabinet for a DI electric guitar: light compression, a touch of edge on hard picking.",
    stages: [
      { kind: COMPRESSOR_KIND, params: PICKING_COMPRESSOR },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "FireAmp", values: { gain: 0.22, tone: 0.5, output: 0.8, drywet: 1 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.gain", range: [0.15, 0.45] }, { macro: "tone", param: "values.tone", range: [0.2, 0.8] }],
      },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Cabs2", values: { lowpass: 0.7, hipass: 0.15 }, mix: 1 },
        bindings: [{ macro: "tone", param: "values.lowpass", range: [0.45, 0.95] }],
      },
    ],
    macros: { drive: 0.35, tone: 0.5 },
    makeupDb: 3.1,
  },
  "guitar-crunch": {
    description: "Crunch amp and cabinet for a DI electric guitar: rhythm drive for rock and indie.",
    stages: [
      { kind: COMPRESSOR_KIND, params: PICKING_COMPRESSOR },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "GrindAmp", values: { gain: 0.45, tone: 0.5, output: 0.8, drywet: 1 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.gain", range: [0.2, 0.8] }, { macro: "tone", param: "values.tone", range: [0.2, 0.8] }],
      },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Cabs2", values: { lowpass: 0.6, hipass: 0.2 }, mix: 1 },
        bindings: [{ macro: "tone", param: "values.lowpass", range: [0.4, 0.85] }],
      },
    ],
    macros: { drive: 0.42, tone: 0.5 },
    makeupDb: -8.5,
  },
  "guitar-lead": {
    description: "Lead amp, cabinet and a tempo-synced delay for a DI electric guitar: singing sustain for solos.",
    stages: [
      { kind: COMPRESSOR_KIND, params: PICKING_COMPRESSOR },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "LeadAmp", values: { gain: 0.6, tone: 0.55, output: 0.8, drywet: 1 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.gain", range: [0.3, 0.9] }, { macro: "tone", param: "values.tone", range: [0.25, 0.85] }],
      },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Cabs2", values: { lowpass: 0.6, hipass: 0.2 }, mix: 1 },
        bindings: [{ macro: "tone", param: "values.lowpass", range: [0.4, 0.85] }],
      },
      {
        kind: DELAY_KIND,
        params: { frames: 24_000, feedback: 0.3, mix: 0.18, damping: 0.5, pingPong: false, sync: "1/8D", bpm: 120 },
        tempoSynced: true,
      },
    ],
    macros: { drive: 0.5, tone: 0.5 },
    makeupDb: -8.7,
  },
  "guitar-high-gain": {
    description: "High-gain rhythm amp for a DI electric guitar: a noise gate, a tight saturated amp and a 4x12-style cabinet for heavy riffs and palm mutes.",
    stages: [
      { kind: GATE_KIND, params: { thresholdDb: -58, rangeDb: -80, attackMs: 0.3, holdMs: 30, releaseMs: 70 } },
      { kind: COMPRESSOR_KIND, params: PICKING_COMPRESSOR },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "LeadAmp", values: { gain: 0.85, tone: 0.5, output: 0.8, drywet: 1 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.gain", range: [0.6, 1] }, { macro: "tone", param: "values.tone", range: [0.25, 0.8] }],
      },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Cabs2", values: { lowpass: 0.55, hipass: 0.3 }, mix: 1 },
        bindings: [{ macro: "tone", param: "values.lowpass", range: [0.4, 0.8] }],
      },
    ],
    macros: { drive: 0.6, tone: 0.5 },
    makeupDb: -10.5,
  },
  "bass-di": {
    description: "DI bass finish: compression and gentle tube warmth, low end kept mono and centered.",
    stages: [
      { kind: COMPRESSOR_KIND, params: BASS_COMPRESSOR },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Tube2", values: { input: 0.5, tube: 0.3 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.tube", range: [0, 0.8] }],
      },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Cabs2", values: { lowpass: 0.85, hipass: 0 }, mix: 1 },
        bindings: [{ macro: "tone", param: "values.lowpass", range: [0.55, 1] }],
      },
    ],
    macros: { drive: 0.38, tone: 0.6 },
    makeupDb: -2.8,
  },
  "bass-amp": {
    description: "Bass amp and cabinet: compression into a growling amp with sub and dub weight.",
    stages: [
      { kind: COMPRESSOR_KIND, params: BASS_COMPRESSOR },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "BassAmp", values: { high: 0.6, dry: 0.4, dub: 0.35, sub: 0 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.dub", range: [0.1, 0.8] }, { macro: "tone", param: "values.high", range: [0.3, 0.9] }],
      },
    ],
    macros: { drive: 0.36, tone: 0.5 },
    makeupDb: -0.6,
  },
  epiano: {
    description: "Electric piano finish: soft tube drive, stereo tremolo and a light chorus.",
    stages: [
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Tube2", values: { input: 0.5, tube: 0.25 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.tube", range: [0, 0.7] }],
      },
      {
        kind: TREMOLO_KIND,
        params: { rateHz: 4.5, depth: 0.3, spread: 0.8 },
        bindings: [{ macro: "motion", param: "depth", range: [0, 0.75] }],
      },
      { kind: CHORUS_KIND, params: { voices: 2, rateHz: 0.5, depthMs: 4, spread: 0.7, mix: 0.2 } },
    ],
    macros: { drive: 0.35, motion: 0.4 },
    makeupDb: 2.5,
  },
  "tape-keys": {
    description: "Lo-fi tape keys: tape saturation and flutter with a slow pitch wobble.",
    stages: [
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "ToTape9", values: { input: 0.5, flutter: 0.4, flutspd: 0.3 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.input", range: [0.35, 0.8] }],
      },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Vibrato", values: { speed: 0.12, depth: 0.08, fmspeed: 0.3, fmdepth: 0.1, invwet: 1 }, mix: 1 },
        bindings: [{ macro: "motion", param: "values.depth", range: [0, 0.7] }],
      },
    ],
    macros: { drive: 0.3, motion: 0.3 },
    makeupDb: 1.2,
  },
  "pad-lush": {
    description: "Lush synth pad finish: a wide three-voice chorus and a touch of tape saturation.",
    stages: [
      {
        kind: CHORUS_KIND,
        params: { voices: 3, rateHz: 0.35, depthMs: 6, spread: 0.9, mix: 0.35 },
        bindings: [{ macro: "motion", param: "depthMs", range: [1, 12] }],
      },
      { kind: AIRWINDOWS_KIND, params: { algorithm: "ToTape9", values: { input: 0.5, flutter: 0.12, flutspd: 0.25 }, mix: 1 } },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Tube2", values: { input: 0.5, tube: 0.15 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.tube", range: [0, 0.55] }],
      },
    ],
    macros: { drive: 0.27, motion: 0.45 },
    makeupDb: 2.6,
  },
  "pluck-room": {
    description: "Pluck and bell finish: a short small-room reverb and a gentle return filter, so the attack sits in a space.",
    stages: [
      {
        kind: REVERB_KIND,
        params: { space: "room-small", room: 0.45, mix: 0.2, predelayFrames: 480, lowCutHz: 250, highCutHz: 9_000 },
        bindings: [{ macro: "motion", param: "mix", range: [0.08, 0.4] }],
      },
    ],
    macros: { motion: 0.38 },
    makeupDb: 2,
  },
  "lead-delay": {
    description: "Synth lead finish: soft tube drive and a tempo-synced dotted-eighth delay.",
    stages: [
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Tube2", values: { input: 0.5, tube: 0.3 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.tube", range: [0, 0.8] }],
      },
      {
        kind: DELAY_KIND,
        params: { frames: 24_000, feedback: 0.28, mix: 0.16, damping: 0.55, pingPong: true, sync: "1/8D", bpm: 120 },
        tempoSynced: true,
        bindings: [{ macro: "motion", param: "feedback", range: [0.1, 0.5] }],
      },
    ],
    macros: { drive: 0.38, motion: 0.45 },
    makeupDb: 0,
  },
  "synth-bass": {
    description: "Synth bass finish: glue compression and tube warmth, low end kept mono.",
    stages: [
      { kind: COMPRESSOR_KIND, params: { thresholdDb: -20, ratio: 3, attackMs: 20, releaseMs: 160, kneeDb: 6, makeupDb: 3, mix: 1, sidechain: null } },
      {
        kind: AIRWINDOWS_KIND,
        params: { algorithm: "Tube2", values: { input: 0.5, tube: 0.25 }, mix: 1 },
        bindings: [{ macro: "drive", param: "values.tube", range: [0, 0.75] }],
      },
    ],
    macros: { drive: 0.33 },
    makeupDb: 0,
  },
};
