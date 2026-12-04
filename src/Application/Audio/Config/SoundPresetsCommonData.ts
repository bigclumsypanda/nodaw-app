import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { DrumParams } from "@/Application/Audio/Types/DrumParams";
import type { DxOperatorParams } from "@/Application/Audio/Types/DxOperatorParams";
import type { DxParams } from "@/Application/Audio/Types/DxParams";
import type { ElementsParams } from "@/Application/Audio/Types/ElementsParams";
import type { EnvelopeParams } from "@/Application/Audio/Types/EnvelopeParams";
import type { PatchNode } from "@/Application/Audio/Types/PatchNode";
import type { PlaitsParams } from "@/Application/Audio/Types/PlaitsParams";
import type { RingsParams } from "@/Application/Audio/Types/RingsParams";
import type { SynthParams } from "@/Application/Audio/Types/SynthParams";
import type { WavetableParams } from "@/Application/Audio/Types/WavetableParams";
import { GM_DRUM_MAP } from "@/Domain/Music/Expansion/Config/DrumLanes";

export function env(attackS: number, decayS: number, sustain: number, releaseS: number): EnvelopeParams
{
  return { attackS, decayS, sustain, releaseS };
}

export function macro(target: string, min: number, max: number, curve: "linear" | "exp", defaultValue: number): SoundMacroBinding
{
  return { target, min, max, curve, default: defaultValue };
}

export const LEVEL: SoundMacroBinding = macro("sound.level", -24, 6, "linear", 0.72);

type DxQuad = readonly [number, number, number, number];

// coarse: 0 = ×0.5, 1 = ×1, n = ×n; level and envelope rates/levels are 0..99.
export function dxOp(coarse: number, level: number, rates: DxQuad, levels: DxQuad, extra: Partial<DxOperatorParams> = {}): DxOperatorParams
{
  return {
    envelope: { rates: [...rates], levels: [...levels] },
    level,
    fixed: false,
    coarse,
    fine: 0,
    detune: 0,
    velocitySensitivity: 0,
    ampModSensitivity: 0,
    rateScaling: 0,
    breakPoint: 39,
    leftDepth: 0,
    rightDepth: 0,
    leftCurve: 0,
    rightCurve: 0,
    ...extra,
  };
}

export function baseDx(operators: readonly DxOperatorParams[], overrides: Partial<Omit<DxParams, "operators">>): DxParams
{
  return {
    algorithm: 32,
    feedback: 0,
    oscSync: true,
    operators: [0, 1, 2, 3, 4, 5].map((index) => operators[index] ?? dxOp(1, 0, [99, 99, 99, 99], [0, 0, 0, 0])),
    pitchEnvelope: { rates: [99, 99, 99, 99], levels: [50, 50, 50, 50] },
    lfo: { rate: 35, delay: 0, pitchDepth: 0, ampDepth: 0, sync: true, waveform: 0, pitchSensitivity: 3 },
    transpose: 0,
    level: 0.85,
    voices: 8,
    mono: false,
    fineCents: 0,
    pitchCents: 0,
    glideS: 0,
    brightness: 0.5,
    attack: 0,
    release: 0,
    character: 0,
    motion: 0,
    ...overrides,
  };
}

export function baseSynth(overrides: Partial<SynthParams>): SynthParams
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

export function baseDrum(overrides: Partial<DrumParams>): DrumParams
{
  const base: DrumParams = {
    kick: { tuneHz: 48, decayS: 0.45, pitchSweep: 2.6, click: 0.35, drive: 0.5, levelDb: -3, pan: 0 },
    snare: { toneHz: 190, decayS: 0.24, toneMix: 0.5, snap: 0.5, levelDb: -6, pan: 0 },
    clap: { decayS: 0.32, toneHz: 1_100, spreadMs: 9, levelDb: -6, pan: 0 },
    hatClosed: { decayS: 0.05, metallic: 0.7, toneHz: 8_000, levelDb: -12, pan: 0 },
    hatOpen: { decayS: 0.38, metallic: 0.7, toneHz: 8_000, levelDb: -12, pan: 0 },
    cymbal: { decayS: 0.7, metallic: 0.55, toneHz: 4_500, levelDb: -15, pan: 0 },
    tom: { tuneHz: 150, decayS: 0.38, pitchSweep: 1.3, noiseMix: 0.08, levelDb: -8, pan: 0 },
    perc: { tuneHz: 800, decayS: 0.14, fmAmount: 2.5, fmRatio: 3.5, noiseMix: 0.15, levelDb: -10, pan: 0 },
  };

  return { ...base, ...overrides };
}

export function baseWavetable(overrides: Partial<WavetableParams>): WavetableParams
{
  const base: WavetableParams = {
    table: 0,
    position: 0,
    morphLfoRateHz: 0,
    morphLfoAmount: 0,
    level: 0.85,
    voices: 4,
    transposeSemitones: 0,
    fineCents: 0,
    ampEnv: env(0.01, 0.4, 0.8, 0.4),
    velocityAmp: 0.6,
    glideS: 0,
  };

  return { ...base, ...overrides };
}

export function basePlaits(overrides: Partial<PlaitsParams>): PlaitsParams
{
  const base: PlaitsParams = {
    engine: 0,
    harmonics: 0.5,
    timbre: 0.5,
    morph: 0.5,
    decay: 0.5,
    lpgColour: 0.5,
    level: 0.85,
    voices: 4,
    transposeSemitones: 0,
    fineCents: 0,
    velocityAmp: 0.6,
    pitchCents: 0,
    glideS: 0,
  };

  return { ...base, ...overrides };
}

export function synthPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: SynthParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "synth", gainDb: 0, params } };
}

export function drumPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: DrumParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "drum", gainDb: 0, params }, drumMap: GM_DRUM_MAP, fallback: true };
}

export function patchPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, nodes: PatchNode[], macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "patch", gainDb: 0, params: { nodes } } };
}

export function dxPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: DxParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "dx", gainDb: 0, params } };
}

export function wavetablePreset(
  id: string,
  roles: readonly string[],
  tags: readonly string[],
  description: string,
  params: WavetableParams,
  macros: Readonly<Record<string, SoundMacroBinding>>,
): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "wavetable", gainDb: 0, params } };
}

export function plaitsPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: PlaitsParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "plaits", gainDb: 0, params } };
}

export function baseRings(overrides: Partial<RingsParams>): RingsParams
{
  return {
    model: "modal",
    structure: 0.25,
    brightness: 0.5,
    damping: 0.7,
    position: 0.3,
    exciter: "strike",
    releaseDamping: 0.35,
    voices: 4,
    velocityAmp: 0.6,
    hardness: 0.4,
    width: 0.6,
    level: 0.85,
    transposeSemitones: 0,
    fineCents: 0,
    pitchCents: 0,
    ...overrides,
  };
}

export function ringsPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: RingsParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags: [...tags, "modelled"], description, macros, instrument: { kind: "rings", gainDb: 0, params } };
}

export function baseElements(overrides: Partial<ElementsParams>): ElementsParams
{
  return {
    contour: 0.5,
    bow: 0,
    bowTimbre: 0.5,
    blow: 0,
    blowFlow: 0.5,
    blowTimbre: 0.5,
    strike: 0,
    strikeMallet: 0.5,
    strikeTimbre: 0.5,
    geometry: 0.2,
    brightness: 0.5,
    damping: 0.7,
    position: 0.3,
    space: 0.2,
    voices: 3,
    mono: false,
    velocityAmp: 0.5,
    level: 0.85,
    transposeSemitones: 0,
    fineCents: 0,
    pitchCents: 0,
    glideS: 0,
    ...overrides,
  };
}

export function elementsPreset(
  id: string,
  roles: readonly string[],
  tags: readonly string[],
  description: string,
  params: ElementsParams,
  macros: Readonly<Record<string, SoundMacroBinding>>,
): SoundPreset
{
  return { id, roles, tags: [...tags, "modelled"], description, macros, instrument: { kind: "elements", gainDb: 0, params } };
}
