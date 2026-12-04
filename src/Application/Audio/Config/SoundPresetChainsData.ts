import type { InstrumentChainId } from "./InstrumentChainsConfig";

export const PRESET_CHAINS: Readonly<Record<string, InstrumentChainId>> = {
  "synth/warm-pad": "pad-lush",
  "synth/string-ensemble": "pad-lush",
  "synth/choir-pad": "pad-lush",
  "synth/dark-pad": "pad-lush",
  "synth/brass-pad": "pad-lush",
  "wavetable/pwm-pad": "pad-lush",
  "wavetable/glass-pad": "pad-lush",
  "synth/glass-keys": "pluck-room",
  "fm/kalimba": "pluck-room",
  "fm/marimba": "pluck-room",
  "fm/vibes": "pluck-room",
  "wavetable/sweep-lead": "lead-delay",
  "wavetable/hollow-lead": "lead-delay",
  "fm/lead": "lead-delay",
  "fm/wire-lead": "lead-delay",
  "plaits/va-bass": "synth-bass",
  "synth/lush-strings": "pad-lush",
  "synth/delay-pluck": "pluck-room",
  "fm/lately-bass": "synth-bass",
};
