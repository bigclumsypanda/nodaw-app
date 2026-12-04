import type { FilterMode } from "@/Application/Audio/Types/FilterMode";
import type { LfoShape } from "@/Application/Audio/Types/LfoShape";
import type { ModTarget } from "@/Application/Audio/Types/ModTarget";
import type { OscWaveform } from "@/Application/Audio/Types/OscWaveform";
import type { ZzfxParams } from "@/Application/Audio/Types/ZzfxParams";

export const PATCH_WAVEFORMS: Readonly<Record<string, OscWaveform>> = {
  saw: "saw",
  pulse: "pulse",
  square: "pulse",
  triangle: "triangle",
  tri: "triangle",
  sine: "sine",
  noise: "noise",
};

export const PATCH_FILTER_MODES: Readonly<Record<string, FilterMode>> = {
  lp: "lowpass",
  lowpass: "lowpass",
  hp: "highpass",
  highpass: "highpass",
  bp: "bandpass",
  bandpass: "bandpass",
};

export const PATCH_LFO_SHAPES: Readonly<Record<string, LfoShape>> = {
  sine: "sine",
  triangle: "triangle",
  saw: "saw",
  square: "square",
};

export const PATCH_NODE_KINDS = ["osc", "noise", "filter", "gain", "delay", "mix", "env", "lfo", "distortion", "chorus", "reverb", "zzfx", "sample"] as const;

export const PATCH_TARGETS: Readonly<Record<string, ModTarget>> = {
  amp: "amp",
  "amp.level": "amp",
  pitch: "pitch",
  "osc.pitch": "pitch",
  cutoff: "filterCutoff",
  "filter.cutoff": "filterCutoff",
  resonance: "filterResonance",
  "filter.resonance": "filterResonance",
  gain: "gainLevel",
  "gain.level": "gainLevel",
  "delay.mix": "delayMix",
  drive: "distortionDrive",
  "distortion.drive": "distortionDrive",
  depth: "chorusDepth",
  "chorus.depth": "chorusDepth",
  reverb: "reverbMix",
  "reverb.mix": "reverbMix",
};

export const PATCH_TARGET_NAMES: Readonly<Record<ModTarget, string>> = {
  amp: "amp",
  pitch: "pitch",
  filterCutoff: "filter.cutoff",
  filterResonance: "filter.resonance",
  gainLevel: "gain.level",
  delayMix: "delay.mix",
  distortionDrive: "distortion.drive",
  chorusDepth: "chorus.depth",
  reverbMix: "reverb.mix",
};

export const PATCH_DEFAULT_AMOUNT: Readonly<Record<string, number>> = {
  amp: 1,
  pitch: 0.2,
  filterCutoff: 2,
  filterResonance: 0.5,
  gainLevel: 0.5,
  delayMix: 0.2,
  distortionDrive: 0.5,
  chorusDepth: 0.5,
  reverbMix: 0.3,
};

// ZzFX fields in `zzfx()` array order; aliases match lowercased keys; mirrors `crates/dsp/src/zzfx/params.rs`.
export const PATCH_ZZFX_FIELDS: readonly { readonly field: keyof ZzfxParams; readonly aliases: readonly string[] }[] = [
  { field: "volume", aliases: ["v", "volume"] },
  { field: "randomness", aliases: ["rnd", "randomness"] },
  { field: "frequency", aliases: ["freq", "frequency"] },
  { field: "attack", aliases: ["a", "attack"] },
  { field: "sustain", aliases: ["sus", "sustain"] },
  { field: "release", aliases: ["rel", "release"] },
  { field: "shape", aliases: ["shape", "wave"] },
  { field: "shapeCurve", aliases: ["curve", "shapecurve"] },
  { field: "slide", aliases: ["slide"] },
  { field: "deltaSlide", aliases: ["dslide", "deltaslide"] },
  { field: "pitchJump", aliases: ["jump", "pitchjump"] },
  { field: "pitchJumpTime", aliases: ["jumptime", "pitchjumptime"] },
  { field: "repeatTime", aliases: ["repeat", "repeattime"] },
  { field: "noise", aliases: ["noise"] },
  { field: "modulation", aliases: ["mod", "modulation"] },
  { field: "bitCrush", aliases: ["crush", "bitcrush"] },
  { field: "delay", aliases: ["delay"] },
  { field: "sustainVolume", aliases: ["svolume", "sustainvolume"] },
  { field: "decay", aliases: ["decay"] },
  { field: "tremolo", aliases: ["trem", "tremolo"] },
];

export const PATCH_SETTABLE_FIELDS: Readonly<Record<string, readonly string[]>> = {
  osc: ["level"],
  noise: ["level"],
  zzfx: PATCH_ZZFX_FIELDS.map((entry) => entry.field),
  sample: ["level", "tuneCents"],
  gain: ["level"],
  mix: ["level"],
  filter: ["cutoffHz", "resonance"],
  delay: ["frames", "mix", "feedback"],
  distortion: ["drive", "tone", "mix"],
  chorus: ["rateHz", "depth", "mix"],
  reverb: ["room", "damp", "mix"],
  env: ["attackS", "decayS", "sustain", "releaseS", "amount"],
  lfo: ["rateHz", "amount"],
};

export const PATCH_COST_UNITS: Readonly<Record<string, number>> = {
  osc: 1,
  noise: 1,
  sample: 1,
  gain: 1,
  mix: 1,
  env: 1,
  lfo: 1,
  zzfx: 2,
  filter: 2,
  delay: 2,
  distortion: 2,
  chorus: 3,
  reverb: 4,
};
