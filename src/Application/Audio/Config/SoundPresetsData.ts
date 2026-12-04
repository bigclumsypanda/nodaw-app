import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { EnvelopeParams } from "@/Application/Audio/Types/EnvelopeParams";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { SynthParams } from "@/Application/Audio/Types/SynthParams";

import { PRESET_CHAINS } from "./SoundPresetChainsData";
import { CALIBRATION_DB } from "./SoundPresetsCalibrationData";
import { DRUM_EXTRA_PRESETS } from "./SoundPresetsDrumExtraData";
import { DX_PRESETS } from "./SoundPresetsDxData";
import { ELEMENTS_PRESETS } from "./SoundPresetsElementsData";
import { FAMILY_PRESETS } from "./SoundPresetsFamilyData";
import { FAUST_PRESETS } from "./SoundPresetsFaustData";
import { PATCH_EXTRA_PRESETS } from "./SoundPresetsPatchExtraData";
import { PLAITS_EXTRA_PRESETS } from "./SoundPresetsPlaitsExtraData";
import { RINGS_PRESETS } from "./SoundPresetsRingsData";
import { SFX_PRESETS } from "./SoundPresetsSfxData";
import { SYNTH_EXTRA_PRESETS } from "./SoundPresetsSynthExtraData";
import { WAVETABLE_EXTRA_PRESETS } from "./SoundPresetsWavetableExtraData";

function env(attackS: number, decayS: number, sustain: number, releaseS: number): EnvelopeParams
{
  return { attackS, decayS, sustain, releaseS };
}

function macro(target: string, min: number, max: number, curve: "linear" | "exp", defaultValue: number): SoundMacroBinding
{
  return { target, min, max, curve, default: defaultValue };
}

function synth(id: string, roles: readonly string[], tags: readonly string[], description: string, params: SynthParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return {
    id,
    roles,
    tags,
    description,
    macros,
    instrument: { kind: "synth", gainDb: 0, params },
  };
}

function patch(id: string, roles: readonly string[], tags: readonly string[], description: string, nodes: PatchNode[], macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return {
    id,
    roles,
    tags,
    description,
    macros,
    instrument: { kind: "patch", gainDb: 0, params: { nodes } },
  };
}

function baseSynth(overrides: Partial<SynthParams>): SynthParams
{
  const base: SynthParams = {
    osc1: { waveform: "saw", level: 0.7, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    osc2: { waveform: "saw", level: 0, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    subLevel: 0,
    noiseLevel: 0,
    unison: 1,
    detuneCents: 8,
    spread: 0,
    filter: { cutoffHz: 2_400, resonance: 0.9, envAmount: 0.35, envOctaves: 2.5, keyTrack: 0.5 },
    filterEnv: env(0.005, 0.4, 0.6, 0.25),
    ampEnv: env(0.01, 0.2, 0.8, 0.3),
    lfo: { shape: "sine", rateHz: 4.5, pitchSemitones: 0, filterAmount: 0 },
    glideS: 0,
    mono: false,
    legato: false,
    velocityAmp: 0.6,
    velocityFilter: 0.3,
  };

  return { ...base, ...overrides };
}

const LEVEL = macro("sound.level", -24, 6, "linear", 0.72);

const BASE_PRESETS: readonly SoundPreset[] = [
  synth(
    "synth/sub-bass",
    ["bass"],
    ["bass", "sub", "round", "electronic"],
    "Deep round sub bass with a short glide and a soft lowpass; steady eighths or long notes.",
    baseSynth({
      osc1: { waveform: "sine", level: 0.9, octave: -1, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      subLevel: 0.5,
      filter: { cutoffHz: 500, resonance: 0.7, envAmount: 0.25, envOctaves: 1.5, keyTrack: 0.3 },
      ampEnv: env(0.005, 0.3, 0.9, 0.18),
      velocityAmp: 0.4,
    }),
    {
      level: LEVEL,
      cutoff: macro("sound.cutoff", 120, 1_400, "exp", 0.45),
      attack: macro("sound.attack", 0.001, 0.3, "linear", 0.2),
      release: macro("sound.release", 0.05, 0.8, "linear", 0.25),
      sub: macro("sound.sub", 0, 1, "linear", 0.5),
    },
  ),
  synth(
    "synth/reese-bass",
    ["bass"],
    ["bass", "reese", "detuned", "dark", "electronic"],
    "Detuned saw bass with a wide unison beat; sits under pads and drives hard sections.",
    baseSynth({
      osc2: { waveform: "saw", level: 0.6, octave: 0, semitone: 0, fineCents: -14, pulseWidth: 0.5 },
      unison: 2,
      detuneCents: 22,
      spread: 0.5,
      filter: { cutoffHz: 700, resonance: 1.4, envAmount: 0.3, envOctaves: 2, keyTrack: 0.4 },
      ampEnv: env(0.01, 0.4, 0.9, 0.25),
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 200, 3_000, "exp", 0.5),
      detune: macro("sound.detune", 4, 40, "linear", 0.6),
      attack: macro("sound.attack", 0.001, 0.4, "linear", 0.2),
      release: macro("sound.release", 0.05, 1.2, "linear", 0.2),
      character: macro("sound.resonance", 0.7, 4, "linear", 0.3),
    },
  ),
  synth(
    "synth/pluck-bass",
    ["bass"],
    ["bass", "pluck", "short", "punchy", "electronic"],
    "Punchy plucked bass with a fast filter snap; ideal for syncopated lines.",
    baseSynth({
      osc1: { waveform: "pulse", level: 0.85, octave: -1, semitone: 0, fineCents: 0, pulseWidth: 0.3 },
      filter: { cutoffHz: 350, resonance: 1.2, envAmount: 0.8, envOctaves: 3.2, keyTrack: 0.5 },
      filterEnv: env(0.001, 0.16, 0.0, 0.1),
      ampEnv: env(0.002, 0.22, 0.0, 0.12),
      velocityAmp: 0.8,
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 150, 2_400, "exp", 0.4),
      decay: macro("sound.decay", 0.05, 0.5, "linear", 0.4),
      attack: macro("sound.attack", 0.001, 0.05, "linear", 0.05),
      character: macro("sound.resonance", 0.7, 4, "linear", 0.35),
    },
  ),

  synth(
    "synth/warm-pad",
    ["pad"],
    ["pad", "warm", "wide", "analog", "sustained"],
    "Wide warm analog pad with slow attack and gentle filter motion; beds and transitions.",
    baseSynth({
      osc1: { waveform: "saw", level: 0.5, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      osc2: { waveform: "saw", level: 0.4, octave: 0, semitone: 0, fineCents: 9, pulseWidth: 0.5 },
      subLevel: 0.15,
      unison: 3,
      detuneCents: 14,
      spread: 0.8,
      filter: { cutoffHz: 1_100, resonance: 1.0, envAmount: 0.35, envOctaves: 2, keyTrack: 0.4 },
      filterEnv: env(0.6, 0.8, 0.6, 0.9),
      ampEnv: env(0.5, 0.6, 0.85, 1.1),
      lfo: { shape: "sine", rateHz: 0.45, pitchSemitones: 0, filterAmount: 0.25 },
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 250, 6_000, "exp", 0.5),
      attack: macro("sound.attack", 0.05, 2.5, "linear", 0.3),
      release: macro("sound.release", 0.2, 3.5, "linear", 0.4),
      width: macro("sound.width", 0, 1, "linear", 0.8),
      motion: macro("sound.motion", 0, 1, "linear", 0.25),
      space: macro("sound.space", 0, 1, "linear", 0.35),
    },
  ),
  synth(
    "synth/glass-pad",
    ["pad", "keys"],
    ["pad", "glass", "bright", "shimmer", "sustained"],
    "Bright glassy pad with slow shimmer; cinematic beds and intros.",
    baseSynth({
      osc1: { waveform: "triangle", level: 0.6, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      osc2: { waveform: "sine", level: 0.35, octave: 1, semitone: 0, fineCents: 4, pulseWidth: 0.5 },
      unison: 2,
      detuneCents: 9,
      spread: 0.9,
      filter: { cutoffHz: 2_800, resonance: 0.8, envAmount: 0.2, envOctaves: 1.5, keyTrack: 0.6 },
      ampEnv: env(0.8, 0.7, 0.8, 1.6),
      lfo: { shape: "sine", rateHz: 0.3, pitchSemitones: 0.05, filterAmount: 0.35 },
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 600, 12_000, "exp", 0.5),
      attack: macro("sound.attack", 0.1, 3, "linear", 0.35),
      release: macro("sound.release", 0.4, 5, "linear", 0.5),
      motion: macro("sound.motion", 0, 1, "linear", 0.4),
      width: macro("sound.width", 0, 1, "linear", 0.9),
      space: macro("sound.space", 0, 1, "linear", 0.45),
    },
  ),
  synth(
    "synth/drone",
    ["pad"],
    ["drone", "dark", "slow", "texture", "sustained"],
    "Dark evolving drone with pitch drift; long held beds and tension.",
    baseSynth({
      osc1: { waveform: "sine", level: 0.55, octave: -1, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      osc2: { waveform: "saw", level: 0.2, octave: -2, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      filter: { cutoffHz: 700, resonance: 1.6, envAmount: 0.2, envOctaves: 2, keyTrack: 0.3 },
      ampEnv: env(1.5, 0.5, 0.9, 2.5),
      lfo: { shape: "triangle", rateHz: 0.12, pitchSemitones: 0.25, filterAmount: 0.5 },
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 150, 3_000, "exp", 0.45),
      motion: macro("sound.motion", 0, 1, "linear", 0.5),
      attack: macro("sound.attack", 0.5, 5, "linear", 0.4),
      release: macro("sound.release", 0.5, 8, "linear", 0.6),
      character: macro("sound.resonance", 0.7, 5, "linear", 0.4),
    },
  ),

  synth(
    "synth/e-piano",
    ["keys", "pad"],
    ["keys", "electric", "soft", "mellow", "rhythmic"],
    "Soft electric piano with a bell overtone; chords, arpeggios and verses.",
    baseSynth({
      osc1: { waveform: "sine", level: 0.8, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      osc2: { waveform: "sine", level: 0.25, octave: 2, semitone: 0, fineCents: 3, pulseWidth: 0.5 },
      filter: { cutoffHz: 3_500, resonance: 0.7, envAmount: 0.3, envOctaves: 2, keyTrack: 0.7 },
      ampEnv: env(0.002, 0.9, 0.25, 0.6),
      velocityAmp: 0.8,
      velocityFilter: 0.4,
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 800, 10_000, "exp", 0.5),
      decay: macro("sound.decay", 0.2, 2.5, "linear", 0.4),
      release: macro("sound.release", 0.1, 1.5, "linear", 0.3),
      character: macro("sound.resonance", 0.7, 3, "linear", 0.2),
    },
  ),

  synth(
    "synth/saw-lead",
    ["lead", "arp"],
    ["lead", "saw", "cutting", "detuned", "electronic"],
    "Cutting detuned saw lead with a fast filter envelope; melodies and hooks.",
    baseSynth({
      osc1: { waveform: "saw", level: 0.7, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      osc2: { waveform: "saw", level: 0.5, octave: 0, semitone: 0, fineCents: 11, pulseWidth: 0.5 },
      unison: 2,
      detuneCents: 12,
      spread: 0.5,
      filter: { cutoffHz: 3_200, resonance: 1.1, envAmount: 0.5, envOctaves: 2.5, keyTrack: 0.6 },
      filterEnv: env(0.002, 0.3, 0.4, 0.3),
      ampEnv: env(0.005, 0.2, 0.85, 0.25),
      glideS: 0.02,
      mono: true,
      legato: true,
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 800, 10_000, "exp", 0.5),
      detune: macro("sound.detune", 4, 30, "linear", 0.45),
      attack: macro("sound.attack", 0.001, 0.3, "linear", 0.15),
      release: macro("sound.release", 0.05, 1, "linear", 0.2),
      character: macro("sound.resonance", 0.7, 4, "linear", 0.3),
    },
  ),
  synth(
    "synth/square-lead",
    ["lead"],
    ["lead", "square", "retro", "hollow", "electronic"],
    "Hollow square lead with pulse-width character; chiptune and retro lines.",
    baseSynth({
      osc1: { waveform: "pulse", level: 0.75, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.4 },
      filter: { cutoffHz: 2_600, resonance: 1.0, envAmount: 0.4, envOctaves: 2, keyTrack: 0.6 },
      ampEnv: env(0.005, 0.2, 0.85, 0.2),
      mono: true,
      legato: true,
      glideS: 0.01,
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 600, 9_000, "exp", 0.5),
      attack: macro("sound.attack", 0.001, 0.2, "linear", 0.1),
      release: macro("sound.release", 0.03, 0.8, "linear", 0.2),
      character: macro("sound.resonance", 0.7, 4, "linear", 0.3),
    },
  ),

  patch("synth/riser", ["fx", "pad"], ["riser", "tension", "transition", "noise", "build"], "Noise-and-saw riser with a rising pitch envelope; builds and transitions.", [
    { kind: "osc", id: "osc1", waveform: "saw", level: 0.5, octave: 0, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
    { kind: "noise", id: "noise1", level: 0.15 },
    { kind: "filter", id: "filter1", mode: "highpass", cutoffHz: 400, resonance: 1.0 },
    { kind: "env", id: "rise", attackS: 2.5, decayS: 0.5, sustain: 1, releaseS: 0.4, target: "pitch", amount: 12 },
    { kind: "env", id: "fenv", attackS: 2, decayS: 0.6, sustain: 1, releaseS: 0.5, target: "filterCutoff", amount: 3 },
    { kind: "env", id: "amp", attackS: 0.8, decayS: 0.5, sustain: 1, releaseS: 0.6, target: "amp", amount: 1 },
    { kind: "lfo", id: "trem", shape: "sine", rateHz: 6, target: "gainLevel", amount: 0.3 },
    { kind: "gain", id: "gain1", level: 0.8 },
  ], {
    level: LEVEL,
    brightness: macro("sound.cutoff", 200, 6_000, "exp", 0.4),
    length: macro("sound.attack", 0.5, 6, "linear", 0.5),
    motion: macro("sound.motion", 0, 1, "linear", 0.3),
  }),
];

export const RAW_PRESETS: readonly SoundPreset[] = [
  ...BASE_PRESETS,
  ...FAMILY_PRESETS,
  ...SYNTH_EXTRA_PRESETS,
  ...DX_PRESETS,
  ...RINGS_PRESETS,
  ...ELEMENTS_PRESETS,
  ...FAUST_PRESETS,
  ...WAVETABLE_EXTRA_PRESETS,
  ...PLAITS_EXTRA_PRESETS,
  ...DRUM_EXTRA_PRESETS,
  ...PATCH_EXTRA_PRESETS,
  ...SFX_PRESETS,
];

export const SOUND_PRESETS: readonly SoundPreset[] = RAW_PRESETS.map((preset) => ({
  ...preset,
  ...(PRESET_CHAINS[preset.id] === undefined ? {} : { chain: PRESET_CHAINS[preset.id] }),
  instrument: {
    ...preset.instrument,
    gainDb: CALIBRATION_DB[preset.id] ?? preset.instrument.gainDb,
  },
}));
