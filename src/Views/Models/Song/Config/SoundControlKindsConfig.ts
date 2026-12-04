import { Activity, ArrowLeftRight, AudioWaveform, Flame, MoveHorizontal, Sun, Timer, TrendingUp, Volume2, Waves, Wind, Zap } from "lucide-react";
import type { LucideIcon } from "lucide-react";

export const SOUND_CONTROL_KINDS: readonly { readonly id: string; readonly icon: LucideIcon; readonly words: readonly string[] }[] = [
  { id: "level", icon: Volume2, words: ["level", "volume", "gain", "loud"] },
  { id: "space", icon: Waves, words: ["space", "reverb", "room", "hall", "ambience"] },
  { id: "brightness", icon: Sun, words: ["brightness", "bright", "cutoff", "filter", "tone", "dark"] },
  { id: "resonance", icon: Activity, words: ["resonance", "reso", "q"] },
  { id: "drive", icon: Flame, words: ["drive", "grit", "dirt", "crush", "distortion", "saturation", "fuzz"] },
  { id: "motion", icon: AudioWaveform, words: ["motion", "lfo", "wobble", "vibrato", "tremolo", "chorus", "movement", "mod"] },
  { id: "attack", icon: Zap, words: ["attack", "punch", "snap"] },
  { id: "release", icon: Timer, words: ["release", "decay", "tail", "sustain", "length"] },
  { id: "swell", icon: TrendingUp, words: ["swell", "build", "rise", "intensity", "energy"] },
  { id: "width", icon: MoveHorizontal, words: ["width", "wide", "stereo", "spread"] },
  { id: "pan", icon: ArrowLeftRight, words: ["pan"] },
  { id: "air", icon: Wind, words: ["air", "breath", "noise"] },
];
