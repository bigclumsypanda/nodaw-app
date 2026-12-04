import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { EnvelopeParams } from "@/Application/Audio/Types/EnvelopeParams";
import type { PlaitsParams } from "@/Application/Audio/Types/PlaitsParams";
import type { WavetableParams } from "@/Application/Audio/Types/WavetableParams";

function env(attackS: number, decayS: number, sustain: number, releaseS: number): EnvelopeParams
{
  return { attackS, decayS, sustain, releaseS };
}

function macro(target: string, min: number, max: number, curve: "linear" | "exp", defaultValue: number): SoundMacroBinding
{
  return { target, min, max, curve, default: defaultValue };
}

const LEVEL = macro("sound.level", -24, 6, "linear", 0.72);

function wavetablePreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: WavetableParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "wavetable", gainDb: 0, params } };
}

function plaitsPreset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: PlaitsParams, macros: Readonly<Record<string, SoundMacroBinding>>): SoundPreset
{
  return { id, roles, tags, description, macros, instrument: { kind: "plaits", gainDb: 0, params } };
}

function basePlaits(overrides: Partial<PlaitsParams>): PlaitsParams
{
  return {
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
    ...overrides,
  };
}

function baseWavetable(overrides: Partial<WavetableParams>): WavetableParams
{
  return {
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
    ...overrides,
  };
}

export const FAMILY_PRESETS: readonly SoundPreset[] = [
  wavetablePreset(
    "wavetable/sweep-lead",
    ["lead", "arp"],
    ["lead", "wavetable", "sweep", "bright", "expressive"],
    "Expressive wavetable lead with a slow timbre sweep; the answer to a plain saw when the melody needs light and motion.",
    baseWavetable({
      table: 0,
      position: 0.35,
      morphLfoRateHz: 0.55,
      morphLfoAmount: 0.3,
      ampEnv: env(0.01, 0.5, 0.85, 0.35),
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 0, 1, "linear", 0.45),
      motion: macro("sound.motion", 0, 1, "linear", 0.4),
      attack: macro("sound.attack", 0.002, 1.5, "linear", 0.15),
      release: macro("sound.release", 0.1, 2, "linear", 0.3),
    },
  ),
  wavetablePreset(
    "wavetable/glass-pad",
    ["pad"],
    ["pad", "wavetable", "vocal", "shimmer", "ambient"],
    "Vocal-formant pad with a slow morph; ambience and intros.",
    baseWavetable({
      table: 3,
      position: 0.55,
      morphLfoRateHz: 0.12,
      morphLfoAmount: 0.25,
      ampEnv: env(0.9, 1.2, 0.85, 1.4),
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 0, 1, "linear", 0.55),
      motion: macro("sound.motion", 0, 1, "linear", 0.3),
      attack: macro("sound.attack", 0.05, 3, "linear", 0.35),
      release: macro("sound.release", 0.3, 4, "linear", 0.45),
    },
  ),
  plaitsPreset(
    "plaits/plucked-string",
    ["lead", "keys"],
    ["plucked", "string", "physical", "expressive"],
    "Physically-modelled plucked string (Plaits string engine) with macro control; melodies that need body.",
    basePlaits({ engine: 19, harmonics: 0.35, timbre: 0.4, morph: 0.75, decay: 0.5, lpgColour: 0.65, level: 1, voices: 2, pitchCents: -18 }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 0, 1, "linear", 0.65),
      motion: macro("sound.motion", 0, 1, "linear", 0.3),
      space: macro("sound.space", 0, 1, "linear", 0.3),
    },
  ),
];
