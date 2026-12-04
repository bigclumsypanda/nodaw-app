export const CLIP_DRAWER_STEP_TICKS = 240;

export const CLIP_DRAWER_DEFAULT_VELOCITY = 96;

export const CLIP_DRUM_PREVIEW_VELOCITY = 96;
export const CLIP_DRUM_ACCENT_VELOCITY = 124;

export const CLIP_DRAWER_ROW_HEIGHT = 16;

export const CLIP_DRAWER_KEYS_WIDTH_CLASS = "w-16";
export const CLIP_DRAWER_KEYS_COLUMN = "4rem";

export const CLIP_DRAWER_PIXELS_PER_BAR = 120;

export const CLIP_DRAWER_BLACK_KEY_PCS: readonly number[] = [1, 3, 6, 8, 10];

export const CLIP_DRAWER_MAX_ROWS = 84;

export const CLIP_DRAWER_RANGE_PADDING = 7;

export const CLIP_DRAWER_EMPTY_RANGE = { low: 48, high: 83 } as const;

export const CLIP_DRAWER_DRUM_LANES: readonly string[] = ["k", "s", "h", "o", "p", "c", "r", "t1", "t2", "t3"];

export const CLIP_DRAWER_MIN_STEPS_PER_BAR = 8;
export const CLIP_DRAWER_MAX_STEPS_PER_BAR = 32;

export const CLIP_DRAWER_CONTROLLER_KEYS: Readonly<Record<number, string>> = {
  1: "bootstrap.clipDrawerCc1",
  11: "bootstrap.clipDrawerCc11",
  64: "bootstrap.clipDrawerCc64",
  66: "bootstrap.clipDrawerCc66",
  67: "bootstrap.clipDrawerCc67",
};

export const CLIP_DRAWER_INHERITED_ARTICULATION = "inherited";
