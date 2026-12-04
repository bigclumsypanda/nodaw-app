import type { SoundQualityTier } from "../Interfaces/SoundQualityTier";

export const ACOUSTIC_QUALITY_ORDER = {
  prepared: 0,
  "pro-plugin": 1,
  "good-plugin": 2,
  plugin: 3,
  recording: 4,
  user: 4,
  modelled: 5,
  "other-plugin": 6,
  gm: 7,
  synth: 8,
  "basic-plugin": 9,
  "gm-synth": 10,
  unfinished: 11,
  effect: 12,
} satisfies Record<SoundQualityTier, number>;

export const ELECTRONIC_QUALITY_ORDER = {
  prepared: 0,
  "pro-plugin": 1,
  "good-plugin": 2,
  plugin: 3,
  "other-plugin": 4,
  synth: 5,
  "basic-plugin": 6,
  modelled: 7,
  recording: 8,
  user: 8,
  gm: 9,
  "gm-synth": 10,
  unfinished: 11,
  effect: 12,
} satisfies Record<SoundQualityTier, number>;
