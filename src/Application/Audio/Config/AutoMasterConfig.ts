import type { AirwindowsParams } from "@/Application/Audio/Types/AirwindowsParams";
import type { PeqShape } from "@/Application/Audio/Types/PeqShape";
import type { SoftClipParams } from "@/Application/Audio/Types/SoftClipParams";

export interface ToneBandSpec
{
  readonly shape: PeqShape;
  readonly hz: number;
  readonly q: number;
  readonly fromHz: number;
  readonly toHz: number;
}

export const TONE_BANDS: readonly ToneBandSpec[] = [
  { shape: "lowShelf", hz: 90, q: 0.7, fromHz: 40, toHz: 100 },
  { shape: "peak", hz: 220, q: 1, fromHz: 125, toHz: 315 },
  { shape: "peak", hz: 600, q: 1, fromHz: 400, toHz: 800 },
  { shape: "peak", hz: 1_500, q: 1, fromHz: 1_000, toHz: 2_000 },
  { shape: "peak", hz: 3_500, q: 1, fromHz: 2_500, toHz: 5_000 },
  { shape: "highShelf", hz: 8_000, q: 0.7, fromHz: 6_300, toHz: 10_000 },
];

export const TONE_MAX_DB = 3;
export const TONE_STRENGTH = 0.8;
export const REFERENCE_TOLERANCE_DB = 1;
export const TONE_JUDGED_HZ: readonly [number, number] = [40, 10_000];

export const RELATIVE_FLOOR_DB = -80;

export const PREMASTER_STEM = "#premaster";
export const MASTER_STEM = "#master";

export const LIMITER_ALLOWANCE_DB = 0.7;
export const LOUDNESS_GAIN_RANGE_DB: readonly [number, number] = [-24, 24];

export const DEFAULT_MONO_BELOW_HZ = 120;
export const MONO_BELOW_RANGE_HZ: readonly [number, number] = [40, 300];
export const WIDTH_RANGE: readonly [number, number] = [0, 2];
export const REFERENCE_WIDTH_RANGE: readonly [number, number] = [0.7, 1.3];

export const MASTER_SOFT_CLIP: SoftClipParams = { ceilingDb: -0.3, kneeDb: 3 };

export const GLUE_COLOURS: Readonly<Record<string, AirwindowsParams | null>> = {
  clean: null,
  tape: { algorithm: "ToTape9", values: { input: 0.5, flutter: 0, headbmp: 0.3 }, mix: 0.6 },
  console: { algorithm: "Channel9", values: { consoletype: 0.5, drive: 0.25, output: 1 }, mix: 1 },
};
export const DEFAULT_GLUE = "clean";

export const REFERENCE_GLUE_DB_PER_CREST_DB = 1;
export const REFERENCE_GLUE_MAX_DB = 6;
