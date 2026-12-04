import type { FX_CHAIN_BUSES } from "@/Domain/Music/Score/Config/FxKinds";
import { DEFAULT_SEND_GAIN_DB, DEFAULT_SEND_ROLES } from "@/Domain/Transactions/Config/MixRanges";

export const AUDIO_ENGINE_VERSION = "0.0.1";

export const PLAN_SAMPLE_RATE = 48_000;

export const MAX_DELAY_FRAMES = 96_000;

export const MAX_PLUGIN_PARAM_LANES = 32;

export const DELAY_SYNC_BEATS: Readonly<Record<string, number>> = {
  "1/2": 2,
  "1/4": 1,
  "1/4D": 1.5,
  "1/4T": 2 / 3,
  "1/8": 0.5,
  "1/8D": 0.75,
  "1/8T": 1 / 3,
  "1/16": 0.25,
  "1/16D": 0.375,
  "1/16T": 1 / 6,
};

export const TAKE_ROUNDS = 2;

export const DEFAULT_TRACK_GAIN_DB = -8;

export const BASE_STAGING_GAIN_DB = -8;

export const MAX_PLAN_GAIN_DB = 24;

export const MUSIC_BUS_ID = "music";
export const DRUMS_BUS_ID = "drums";
export const FX_BUS_ID = "fx";
export const ROOM_BUS_ID = "fx-room";

export const FX_CHAIN_BUS_PLAN_IDS = {
  music: MUSIC_BUS_ID,
  drums: DRUMS_BUS_ID,
  fx: FX_BUS_ID,
  room: ROOM_BUS_ID,
} as const satisfies Record<(typeof FX_CHAIN_BUSES)[number], string>;

export const FX_SEND_GAIN_DB = DEFAULT_SEND_GAIN_DB;

export const DRUM_ROLES: ReadonlySet<string> = new Set(["drums"]);

export const SEND_ROLES: ReadonlySet<string> = DEFAULT_SEND_ROLES;

export const DEFAULT_INTENSITY = 3;

export const MIN_AUDIBLE_SEND = 0.001;

export function sendGainDbFromSpace(space: number): number
{
  const normalized = Math.max(0, Math.min(1, space));

  if (normalized <= MIN_AUDIBLE_SEND) {
    return -60;
  }

  return Math.max(-60, 20 * Math.log10(normalized));
}

export interface RoleGainStaging
{
  readonly gainDb: number;
  readonly targetLufs: number;
  readonly spreadLu: number;
  readonly peakWindowDb: readonly [number, number];
}

export const ROLE_GAIN_STAGING: Readonly<Record<string, RoleGainStaging>> = {
  drums: { gainDb: -6, targetLufs: -17.1, spreadLu: 4, peakWindowDb: [-9, -1.5] },
  bass: { gainDb: -7, targetLufs: -20.1, spreadLu: 5, peakWindowDb: [-11, -3] },
  pad: { gainDb: -10, targetLufs: -20.1, spreadLu: 5, peakWindowDb: [-13, -6] },
  keys: { gainDb: -9, targetLufs: -19.1, spreadLu: 5, peakWindowDb: [-13, -6] },
  lead: { gainDb: -8, targetLufs: -19.1, spreadLu: 5, peakWindowDb: [-11, -3.5] },
  arp: { gainDb: -10, targetLufs: -24.1, spreadLu: 5, peakWindowDb: [-12, -5] },
  fx: { gainDb: -12, targetLufs: -14.1, spreadLu: 8, peakWindowDb: [-16, -8] },
};

export function roleGainDb(role: string): number
{
  return ROLE_GAIN_STAGING[role]?.gainDb ?? DEFAULT_TRACK_GAIN_DB;
}

export function roleStagingOffsetDb(role: string): number
{
  return BASE_STAGING_GAIN_DB - roleGainDb(role);
}

export const MAX_LAYER_HEADROOM_DB = 6;

export function layerHeadroomDb(activeLayers: number): number
{
  if (activeLayers <= 0) {
    return 0;
  }

  return Math.min(10 * Math.log10(1 + activeLayers), MAX_LAYER_HEADROOM_DB);
}

export const LEGATO_CONNECT_TOLERANCE_SECONDS = 0.03;

export const ARTICULATION_SWITCH_LEAD_SECONDS = 0.005;

export const KEYSWITCH_VELOCITY = 100;

export const SLIDE_EMULATION = { semitones: 2, seconds: 0.07, steps: 7 } as const;

export const ARTICULATION_FALLBACKS: Readonly<Record<string, readonly string[]>> = { mute: ["dead-note", "palm-mute"], ghost: ["dead-note"] };

export const SUSTAIN_PEDAL_TAGS: readonly string[] = ["piano", "grand", "upright", "keys", "e-piano", "electric-piano", "wurli", "rhodes", "harp", "vibraphone", "mallet", "celesta"];

export const DECAYING_SOUND_TAGS: readonly string[] = [
  "piano",
  "grand",
  "upright",
  "e-piano",
  "electric-piano",
  "wurli",
  "rhodes",
  "mallet",
  "bell",
  "pluck",
  "plucked",
  "guitar",
  "harp",
  "celesta",
  "thumb-piano",
  "mbira",
  "harpsichord",
  "clav",
  "marimba",
  "vibraphone",
];

export const NO_SUSTAIN_PEDAL_TAGS: readonly string[] = ["organ", "harpsichord", "clav"];

export const MAX_ARTICULATION_LAYER_GAIN_DB = 48;
