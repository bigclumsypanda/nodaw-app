import type { SoundPreset } from "@/Application/Audio/Interfaces/SoundPreset";

import { baseSynth, env, LEVEL, macro, synthPreset } from "./SoundPresetsCommonData";

export const FAUST_PRESETS: readonly SoundPreset[] = [
  synthPreset(
    "synth/ladder-bass",
    ["bass"],
    ["bass", "ladder", "analog", "moog", "warm", "resonant", "funk", "electronic"],
    "Analog-style saw bass through a four-pole ladder filter: round, squelchy when the resonance rises; funk, synth-pop and acid-leaning lines.",
    baseSynth({
      osc1: { waveform: "saw", level: 0.8, octave: -1, semitone: 0, fineCents: 0, pulseWidth: 0.5 },
      osc2: { waveform: "pulse", level: 0.35, octave: -1, semitone: 0, fineCents: 6, pulseWidth: 0.4 },
      filter: { cutoffHz: 420, resonance: 2.6, envAmount: 0.6, envOctaves: 2.8, keyTrack: 0.4, mode: "ladder" },
      filterEnv: env(0.002, 0.25, 0.2, 0.15),
      ampEnv: env(0.003, 0.3, 0.85, 0.15),
      velocityAmp: 0.5,
      velocityFilter: 0.5,
      glideS: 0.05,
    }),
    {
      level: LEVEL,
      brightness: macro("sound.cutoff", 120, 2_400, "exp", 0.42),
      resonance: macro("sound.resonance", 0.7, 6, "linear", 0.36),
      attack: macro("sound.attack", 0.001, 0.2, "linear", 0.02),
      release: macro("sound.release", 0.05, 0.8, "linear", 0.13),
    },
  ),
];
