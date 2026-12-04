export const ENGINE_FRAMES_PER_MS = 48;

export const MAX_PLAYHEAD_EXTRAPOLATION_MS = 100;

export const METER_FLOOR_DB = -60;

export const METER_CEILING_DB = 6;

export const METER_TICKS_DB: readonly number[] = [-48, -24, -12, -6];

export const METER_COLOR_DB = { safe: -12, hot: -6 } as const;
