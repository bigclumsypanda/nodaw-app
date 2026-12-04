import type { SfxVariantSources } from "../Interfaces/SfxVariantSources";

export const SFX_RECIPE_MAX_CHARS = 2_048;

export const SFX_SEED_MAX = 999_999;

export const SFX_RENDER_DEFAULT_SEED = 7;
export const SFX_RENDER_DEFAULT_COUNT = 4;
export const SFX_RENDER_DEFAULT_TARGET_RMS_DBFS = -18;
export const SFX_RENDER_MIN_TARGET_RMS_DBFS = -48;
export const SFX_RENDER_MAX_TARGET_RMS_DBFS = 0;

export const SFX_MAKE_MAX_SETS = 8;
export const SFX_MAKE_MAX_TOTAL_VARIANTS = 48;
export const SFX_MAKE_DEFAULT_COUNT = 4;
export const SFX_MAKE_MAX_PREFIX_CHARS = 48;
export const SFX_MAKE_MAX_DESCRIPTION_CHARS = 200;

export const SFX_GENERATE_DEFAULT_SECONDS = 2;
export const SFX_GENERATE_MIN_SECONDS = 0.5;
export const SFX_GENERATE_MAX_SECONDS = 30;
export const SFX_GENERATE_MAX_CLIPS_PER_SET = 8;
export const SFX_GENERATE_MAX_TOTAL_CLIPS = 16;

export const NO_SFX_SOURCES: SfxVariantSources = { content: null, samples: new Set() };
