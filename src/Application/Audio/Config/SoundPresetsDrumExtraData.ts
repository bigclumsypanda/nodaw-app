import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";

import { baseDrum, drumPreset, LEVEL, macro } from "./SoundPresetsCommonData";

export const DRUM_EXTRA_PRESETS: readonly SoundPreset[] = [
  drumPreset(
    "drum/kit-trap",
    ["drums"],
    ["drums", "trap", "808", "hip-hop", "modern"],
    "Trap kit with a long 808-style kick, crisp hats and a snappy snare; modern hip-hop and beats.",
    baseDrum({
      kick: { tuneHz: 40, decayS: 1.2, pitchSweep: 2.6, click: 0.2, drive: 0.5, levelDb: -3, pan: 0 },
      snare: { toneHz: 200, decayS: 0.2, toneMix: 0.35, snap: 0.8, levelDb: -6, pan: 0 },
      clap: { decayS: 0.28, toneHz: 1_200, spreadMs: 14, levelDb: -6, pan: 0 },
      hatClosed: { decayS: 0.03, metallic: 0.85, toneHz: 12_000, levelDb: -12, pan: 0 },
      hatOpen: { decayS: 0.22, metallic: 0.85, toneHz: 12_000, levelDb: -12, pan: 0 },
      tom: { tuneHz: 140, decayS: 0.5, pitchSweep: 1.2, noiseMix: 0.06, levelDb: -8, pan: 0 },
      perc: { tuneHz: 1_200, decayS: 0.12, fmAmount: 3, fmRatio: 5, noiseMix: 0.1, levelDb: -10, pan: 0 },
    }),
    {
      level: LEVEL,
      kickTune: macro("drum.kickTune", 30, 60, "exp", 0.4),
      kickDecay: macro("drum.kickDecay", 0.4, 2, "linear", 0.7),
      kickDrive: macro("drum.kickDrive", 0, 1, "linear", 0.5),
      snareSnap: macro("drum.snareSnap", 0, 1, "linear", 0.8),
      hatDecay: macro("drum.hatDecay", 0.015, 0.25, "linear", 0.06),
      hatMetallic: macro("drum.hatMetallic", 0, 1, "linear", 0.85),
    },
  ),
];
