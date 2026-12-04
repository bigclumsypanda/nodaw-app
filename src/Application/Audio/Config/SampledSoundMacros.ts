import type { SoundMacroBinding } from "@/Application/Audio/Interfaces/SoundMacroBinding";

export const SAMPLED_SOUND_MACROS: Readonly<Record<string, SoundMacroBinding>> = {
  level: { target: "sound.level", min: -24, max: 6, curve: "linear", default: 0 },
  space: { target: "mix.space", min: 0, max: 1, curve: "linear", default: 0.15 },
  brightness: { target: "mix.brightness", min: 0, max: 1, curve: "linear", default: 0.5 },
};
