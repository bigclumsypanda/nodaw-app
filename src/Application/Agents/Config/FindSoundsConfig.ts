import type { SoundQualityTier } from "@/Application/Audio/Interfaces/SoundQualityTier";

import type { SoundChoiceGroup } from "../Types/SoundChoiceGroup";

export const FIND_SOUNDS_PAGE = Object.freeze({ defaultLimit: 16, maxLimit: 60, maxPage: 50 });

export const FIND_SOUNDS_ALTERNATIVES = 8;

export const FIND_SOUNDS_ABOUT_WORDS = 10;

export const FIND_SOUNDS_PLUGIN_CANDIDATES = 400;

export const SOUND_CHOICE_GROUPS = {
  prepared: "pro",
  "pro-plugin": "pro",
  "good-plugin": "pro",
  plugin: "plugin",
  recording: "recorded",
  user: "recorded",
  modelled: "modelled",
  "other-plugin": "plugin",
  gm: "gm",
  "gm-synth": "gm",
  synth: "synth",
  "basic-plugin": "synth",
  unfinished: "rest",
  effect: "rest",
} satisfies Record<SoundQualityTier, SoundChoiceGroup>;

export const SOUND_CHOICE_QUOTAS = {
  pro: 6,
  recorded: 6,
  modelled: 3,
  plugin: 6,
  gm: 2,
  synth: 3,
  rest: 2,
} satisfies Record<SoundChoiceGroup, number>;

export const SOUND_CHOICE_QUOTA_PAGE = 16;

export const SOUND_VARIANT_SUFFIX = /(?:-(?:\d+|v\d+|[ivx]{1,4}))+$/u;
