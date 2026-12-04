import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";
import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";
import type { ElementsParams } from "@/Application/Audio/Types/ElementsParams";

import { baseElements, elementsPreset, LEVEL, macro } from "./SoundPresetsCommonData";

function around(target: string, min: number, max: number, value: number): SoundMacroBinding
{
  return macro(target, min, max, "linear", (value - min) / (max - min));
}

function macros(params: ElementsParams): Readonly<Record<string, SoundMacroBinding>>
{
  const sustained = params.bow > 0 || params.blow > 0;

  const common = {
    level: LEVEL,
    brightness: around("sound.cutoff", 0.1, 0.95, params.brightness),
    decay: around("sound.decay", 0.3, 0.98, params.damping),
    material: around("sound.tone", 0, 0.9, params.geometry),
    character: around("sound.drive", 0.02, 0.5, Math.min(params.position, 0.5)),
  };

  if (!sustained) {
    return common;
  }

  const timbre = params.bow >= params.blow ? params.bowTimbre : params.blowTimbre;

  return { ...common, breath: around("sound.motion", 0.1, 0.9, timbre), swell: around("sound.attack", 0.4, 1, Math.max(params.contour, 0.4)) };
}

function preset(id: string, roles: readonly string[], tags: readonly string[], description: string, params: ElementsParams, playableRange?: readonly [number, number]): SoundPreset
{
  const built = elementsPreset(id, roles, tags, description, params, macros(params));

  return playableRange === undefined ? built : { ...built, playableRange };
}

export const ELEMENTS_PRESETS: readonly SoundPreset[] = [
  preset(
    "elements/bowed-vibraphone",
    ["pad", "keys"],
    ["bowed", "vibraphone", "bar", "glassy", "ambient"],
    "Modeled bowed vibraphone bar: a glassy sustained ring with a touch of mallet; ambient chords and cinematic beds.",
    baseElements({ bow: 0.7, bowTimbre: 0.35, strike: 0.2, contour: 0.6, geometry: 0.45, brightness: 0.6, damping: 0.86, position: 0.3, voices: 3 }),
  ),
];
