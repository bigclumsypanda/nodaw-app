export const RENDER_AHEAD_FORMAT = "render-ahead-7";

// Mirrors `PRE_ROLL_FRAMES` in `src-tauri/src/render_ahead/mod.rs`.
export const RENDER_AHEAD_PRE_ROLL_FRAMES = 96_000;

export const RENDER_AHEAD_DRUM_PRE_ROLL_FRAMES = 6 * 48_000;

export const RENDER_AHEAD_JOIN_FRAMES = 1_024;

export const RENDER_AHEAD_RELEASE_GUARD_FRAMES = 3 * 48_000;

export const RENDER_AHEAD_LATENCY_MARGIN_FRAMES = 48_000;

export const RENDER_AHEAD_MIN_SECTION_FRAMES = 4 * 48_000;

export const RENDER_AHEAD_MAX_SECTIONS = 256;

export const RENDER_AHEAD_HEAVY_KINDS: ReadonlySet<string> = new Set(["clap", "sfizz", "elements", "rings", "soundfont", "kit"]);

export const RENDER_AHEAD_HEAVY_INSERTS: ReadonlySet<string> = new Set(["amp"]);

export const RENDER_AHEAD_AUDIO_KINDS: ReadonlySet<string> = new Set(["stem", "clip"]);

export const RENDER_AHEAD_RETRY_MS = 120_000;

export const RENDER_AHEAD_DEMAND_WAIT_MS = 180_000;

export const RENDER_AHEAD_MEASURE_HOLD_MS = 45_000;

export const RENDER_AHEAD_URGENT_WORKERS = 6;

export const RENDER_AHEAD_MEMORY_RETRY_MS = 3_000;
export const RENDER_AHEAD_MEMORY_RETRIES = 20;

export const RENDER_AHEAD_NO_MEMORY = /not enough memory to start/u;

export const RENDER_AHEAD_SWAP_DELAY_MS = 1_500;

export const RENDER_AHEAD_SUSTAIN_CONTROLLER = 64;
export const RENDER_AHEAD_SUSTAIN_DOWN = 64;

export const RENDER_AHEAD_READY_ENTRIES = 512;

// Matches the native error text in `render_ahead/store.rs`; group 1 is the stem key.
export const RENDER_AHEAD_MISSING_STEM = /prepared track ([0-9a-f]+) is missing or damaged/u;
