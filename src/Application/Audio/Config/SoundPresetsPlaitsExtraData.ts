import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";

import { basePlaits, LEVEL, macro, plaitsPreset } from "./SoundPresetsCommonData";

export const PLAITS_EXTRA_PRESETS: readonly SoundPreset[] = [
  plaitsPreset(
    "plaits/va-bass",
    ["bass"],
    ["bass", "analog", "round", "electronic", "sub"],
    "Round virtual-analog bass with a soft low-pass gate and a hint of unison; steady lines under dense mixes.",
    basePlaits({ engine: 8, harmonics: 0.35, timbre: 0.45, morph: 0.2, decay: 0.3, lpgColour: 0.45, level: 0.9, voices: 2, transposeSemitones: -12, velocityAmp: 0.7 }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 0, 1, "linear", 0.45),
      character: macro("sound.motion", 0, 1, "linear", 0.2),
      width: macro("sound.width", 0, 1, "linear", 0.15),
    },
  ),
];
