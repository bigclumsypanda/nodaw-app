import type { BitcrushParams } from "@/Application/Audio/Types/BitcrushParams";
import type { ChannelFilterParams } from "@/Application/Audio/Types/ChannelFilterParams";
import type { GateParams } from "@/Application/Audio/Types/GateParams";
import type { StutterMode } from "@/Application/Audio/Types/StutterMode";
import type { StutterParams } from "@/Application/Audio/Types/StutterParams";
import type { StutterRate } from "@/Application/Audio/Types/StutterRate";

export const FILTER_KIND = "filter";
export const GATE_KIND = "gate";
export const BITCRUSH_KIND = "bitcrush";
export const STUTTER_KIND = "stutter";
export const TAPESTOP_KIND = "tapestop";

export const EXP_CURVATURE = 3;

const FILTER_OPEN_HZ = 20_000;
const FILTER_CLOSED_HZ = 150;
const LOWCUT_OFF_HZ = 20;
const LOWCUT_FULL_HZ = 2_000;
const FILTER_RESONANCE = 0.9;
const LOWCUT_RESONANCE = 0.707;

export function filterCutoffHz(value: number): number
{
  return FILTER_OPEN_HZ * (FILTER_CLOSED_HZ / FILTER_OPEN_HZ) ** clampUnit(value);
}

export function lowcutHz(value: number): number
{
  return LOWCUT_OFF_HZ * (LOWCUT_FULL_HZ / LOWCUT_OFF_HZ) ** clampUnit(value);
}

export function lowpassParams(value: number): ChannelFilterParams
{
  return { mode: "lowpass", cutoffHz: filterCutoffHz(value), resonance: FILTER_RESONANCE, mix: 1 };
}

export function lowcutParams(value: number): ChannelFilterParams
{
  return { mode: "highpass", cutoffHz: lowcutHz(value), resonance: LOWCUT_RESONANCE, mix: 1 };
}

// The engine's gate lane (`Amount`) uses the same mapping.
export function gateParams(value: number): GateParams
{
  const amount = clampUnit(value);

  return { thresholdDb: -70 + 35 * amount, rangeDb: -80 * Math.min(1, amount * 4), attackMs: 0.5, holdMs: 40, releaseMs: 120 };
}

export function crushParams(value: number): BitcrushParams
{
  return { bits: 6, downsample: 8, amount: clampUnit(value), mix: 1 };
}

export const STUTTER_RATES: ReadonlySet<StutterRate> = new Set(["1/4", "1/8", "1/8T", "1/16", "1/16T", "1/32"]);
export const DEFAULT_STUTTER_RATE: StutterRate = "1/16";

export function stutterParams(value: number, rate: StutterRate, mode: StutterMode, bpm: number): StutterParams
{
  return { mode, rate, duty: 0.5, depth: clampUnit(value), captureBeats: 1, bpm: Math.max(20, Math.min(400, bpm)) };
}

function clampUnit(value: number): number
{
  return Math.max(0, Math.min(1, value));
}
