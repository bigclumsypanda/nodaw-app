import type { AutoMixProfile } from "@/Application/Audio/Interfaces/AutoMixProfile";
import type { MaskingRule } from "@/Application/Audio/Interfaces/MaskingRule";

// ISO 1/3-octave band centers, mirroring Rust `stem::THIRD_OCTAVE_HZ`.
export const THIRD_OCTAVE_HZ: readonly number[] = [
  25,
  31.5,
  40,
  50,
  63,
  80,
  100,
  125,
  160,
  200,
  250,
  315,
  400,
  500,
  630,
  800,
  1_000,
  1_250,
  1_600,
  2_000,
  2_500,
  3_150,
  4_000,
  5_000,
  6_300,
  8_000,
  10_000,
  12_500,
  16_000,
  20_000,
];

export const STEM_WINDOW_SECONDS = 20;
export const STEM_WINDOW_STEP_SECONDS = 2;
export const STEM_WINDOW_CANDIDATES = 3;
export const MIX_STEM_WINDOWS = 1;
export const STEM_NOTE_WEIGHT_MAX_SECONDS = 6;

export const MAX_TRIM_DB = 12;
export const DECISION_STEP_DB = 0.5;

export const FLAT_CREST_DB = 8;
export const COMPRESSOR_THRESHOLD_BELOW_MIDPOINT_DB = 1;
export const COMPRESSOR_THRESHOLD_RANGE_DB: readonly [number, number] = [-40, -3];

export const HPF_BELOW_LOWEST_NOTE = 0.7;
export const HPF_BELOW_LOWEST_NOTE_ALONE = 0.5;
export const HPF_MIN_HZ = 20;
export const HPF_CEILING_HZ: Readonly<Record<string, number>> = { lead: 250, arp: 250, keys: 180, pad: 200 };

export const MASKING_MARGIN_DB = 6;
export const MASKING_FOCUS_DB = 9;
export const MASKING_MAX_CUT_DB = 3;
export const MASKING_CUT_Q = 1;
export const MASKING_MIN_CUT_DB = 1;
export const MASKING_MAX_CUTS_PER_TRACK = 3;

export const AUTOMIX_EQ_BANDS = MASKING_MAX_CUTS_PER_TRACK + 1;
export const AUTOMIX_FLAT_BAND = { shape: "peak", hz: 1_000, gainDb: 0, q: 1 } as const;

export const AUTOMIX_BYPASSED_RATIO = 1;

export const OPEN_HPF_HZ = 20;
export const MASKING_REPORT_DB = 3;

export const TILT_RANGE_HZ: readonly [number, number] = [100, 10_000];
export const TILT_TOLERANCE_DB_PER_OCTAVE = 2.5;
export const TILT_SHELF_HZ = 2_500;
export const TILT_MAX_DB = 2;
export const TILT_SHELF_Q = 0.7;

export const AUTO_PAN_SPREAD: Readonly<Record<string, number>> = {
  lead: 0.25,
  keys: 0.35,
  arp: 0.4,
  pad: 0.5,
  guitar: 0.6,
};

export const GUITAR_MIX_ROLE = "guitar";
export const GUITAR_ACCOMPANIMENT_ROLES: ReadonlySet<string> = new Set(["keys", "pad", "arp"]);
export const GUITAR_AMP_ALGORITHMS: ReadonlySet<string> = new Set(["FireAmp", "GrindAmp", "LeadAmp"]);

export const MASKING_RULES: readonly MaskingRule[] = [
  { over: "lead", under: ["keys", "arp", "pad", "guitar"], fromHz: 250, toHz: 5_000 },
  { over: "guitar", under: ["keys", "pad"], fromHz: 250, toHz: 5_000 },
  { over: "keys", under: ["pad"], fromHz: 250, toHz: 5_000 },
  { over: "arp", under: ["pad"], fromHz: 250, toHz: 5_000 },
  { over: "bass", under: ["pad", "keys", "guitar"], fromHz: 80, toHz: 250 },
];

export const AUTOMIX_ANCHOR_LUFS = -22.5;

export const AUTOMIX_PROFILES: Readonly<Record<string, AutoMixProfile>> = {
  neutral: {
    loudnessLu: { drums: 2, bass: 0.5, lead: 1, keys: -0.5, pad: -3, arp: -2, guitar: 1.5, fx: null },
    tiltDbPerOctave: { bass: -8.5, lead: 2, keys: -4, pad: -4, arp: 0.5, guitar: -4.5 },
  },
  pop: {
    loudnessLu: { drums: 2.5, bass: 1, lead: 1.5, keys: -1, pad: -3.5, arp: -2, guitar: 1, fx: null },
    tiltDbPerOctave: { bass: -8, lead: 2.5, keys: -3.5, pad: -3.5, arp: 1, guitar: -4 },
  },
  rock: {
    loudnessLu: { drums: 3, bass: 1, lead: 1.5, keys: 0, pad: -3.5, arp: -2.5, guitar: 3.5, fx: null },
    tiltDbPerOctave: { bass: -8.5, lead: 2, keys: -4, pad: -4, arp: 0.5, guitar: -4.5 },
  },
  metal: {
    loudnessLu: { drums: 3, bass: 1, lead: 1, keys: -1, pad: -3.5, arp: -2.5, guitar: 4, fx: null },
    tiltDbPerOctave: { bass: -8.5, lead: 2, keys: -4, pad: -4, arp: 0.5, guitar: -4 },
  },
  electronic: {
    loudnessLu: { drums: 3.5, bass: 2, lead: 0.5, keys: -1.5, pad: -3, arp: -1.5, guitar: -0.5, fx: null },
    tiltDbPerOctave: { bass: -8, lead: 2.5, keys: -3.5, pad: -3.5, arp: 1, guitar: -4 },
  },
  hiphop: {
    loudnessLu: { drums: 3.5, bass: 2.5, lead: 0.5, keys: -1, pad: -4, arp: -3, guitar: -0.5, fx: null },
    tiltDbPerOctave: { bass: -9.5, lead: 2, keys: -4, pad: -4, arp: 0.5, guitar: -4.5 },
  },
  lofi: {
    loudnessLu: { drums: 1, bass: 1.5, lead: 0, keys: 0.5, pad: -2.5, arp: -2.5, guitar: 0.5, fx: null },
    tiltDbPerOctave: { bass: -10, lead: 0.5, keys: -5.5, pad: -5.5, arp: -1, guitar: -6 },
  },
  orchestral: {
    loudnessLu: { drums: 0, bass: -1, lead: 1, keys: -0.5, pad: -0.5, arp: -2, guitar: -1, fx: null },
    tiltDbPerOctave: { bass: -9, lead: 1.5, keys: -4.5, pad: -4.5, arp: 0, guitar: -5 },
  },
  jazz: {
    loudnessLu: { drums: 0.5, bass: 1, lead: 1, keys: 0.5, pad: -3, arp: -2.5, guitar: 0.5, fx: null },
    tiltDbPerOctave: { bass: -9.5, lead: 1, keys: -5, pad: -5, arp: -0.5, guitar: -5.5 },
  },
  ambient: {
    loudnessLu: { drums: -1.5, bass: -1, lead: 0, keys: 0, pad: 0, arp: -1.5, guitar: -0.5, fx: null },
    tiltDbPerOctave: { bass: -9.5, lead: 1, keys: -5, pad: -5, arp: -0.5, guitar: -5.5 },
  },
  "game-chiptune": {
    loudnessLu: { drums: 2, bass: 1, lead: 1.5, keys: 0, pad: -2, arp: -0.5, guitar: 0.5, fx: null },
    tiltDbPerOctave: { bass: -7, lead: 3.5, keys: -2.5, pad: -2.5, arp: 2, guitar: -3 },
  },
};

export const DEFAULT_AUTOMIX_PROFILE = "neutral";

export const STEM_CACHE_ENTRIES = 4_096;

export const STEM_TRANSIENT_FAILURE = /is prepared again/u;
export const STEM_LATEST_ENTRIES = 512;
// The native analysis command accepts at most 96 stems per request.
export const STEM_BATCH_SIZE = 48;

export const STEM_REQUEUE_ATTEMPTS = 3;
export const PLAYBACK_STEM_CHANNEL = "playback";
export const MIX_ROUNDS = 6;
