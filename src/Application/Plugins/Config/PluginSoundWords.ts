import type { PluginSoundDescriptors } from "@/Application/Ports/Interfaces/PluginSoundMeasure";

import type { PluginBrightness } from "../Interfaces/PluginBrightness";

export const PLUGIN_SOUND_AUDIBLE_LUFS = -60;

export const PLUGIN_BRIGHTNESS_QUANTILES: Readonly<Record<keyof PluginBrightness, number>> = { darkHz: 0.2, warmHz: 0.45, brightHz: 0.75, airyHz: 0.9 };

export const PLUGIN_BRIGHTNESS_MIN_PRESETS = 40;

export const DEFAULT_PLUGIN_BRIGHTNESS: PluginBrightness = { darkHz: 280, warmHz: 500, brightHz: 880, airyHz: 1_700 };

export const PLUGIN_SOUND_WORDS: Readonly<Record<string, (descriptors: PluginSoundDescriptors, scale: PluginBrightness) => boolean>> = {
  bright: (d, b) => (d.centroidHz ?? 0) >= b.brightHz,
  brilliant: (d, b) => (d.centroidHz ?? 0) >= b.brightHz,
  airy: (d, b) => (d.centroidHz ?? 0) >= b.airyHz || d.noisiness > 0.3,
  dark: (d, b) => (d.centroidHz ?? Number.POSITIVE_INFINITY) <= b.darkHz,
  warm: (d, b) => (d.centroidHz ?? Number.POSITIVE_INFINITY) <= b.warmHz,
  short: (d) => d.sustainDb < -18,
  pluck: (d) => d.sustainDb < -18 && d.attackMs < 30,
  plucky: (d) => d.sustainDb < -18 && d.attackMs < 30,
  stab: (d) => d.sustainDb < -18 && d.attackMs < 30,
  long: (d) => d.sustainDb > -8,
  sustained: (d) => d.sustainDb > -8,
  soft: (d) => d.attackMs > 60,
  slow: (d) => d.attackMs > 150,
  swell: (d) => d.attackMs > 150,
  punchy: (d) => d.attackMs < 15 && (d.crestDb ?? 0) > 9,
  fast: (d) => d.attackMs < 15,
  wide: (d) => d.width > 0.25,
  stereo: (d) => d.width > 0.25,
  narrow: (d) => d.width < 0.08,
  noisy: (d) => d.noisiness > 0.35,
  clean: (d) => d.noisiness < 0.12,
  pure: (d) => d.noisiness < 0.12,
};
