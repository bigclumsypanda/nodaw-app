import { CHORUS_KIND, DELAY_KIND, GRANULAR_KIND, REVERB_KIND, TREMOLO_KIND } from "./DefaultMixChainConfig";

export const AMP_ENGINE_PATH = "@project/amps/";
export const CAB_ENGINE_PATH = "@project/cabs/";

export const CHAIN_AMP_ALGORITHMS: ReadonlySet<string> = new Set(["FireAmp", "GrindAmp", "LeadAmp", "BassAmp"]);

export const CHAIN_CAB_ALGORITHMS: ReadonlySet<string> = new Set(["Cabs2"]);

export const AMP_DRIVE_RANGE_DB: readonly [number, number] = [-12, 12];

export const CAB_TONE_RANGE_HZ: readonly [number, number] = [2_500, 16_000];

export const CAB_LOW_CUT_HZ = 40;

export const NO_TRACK_GEAR = { amp: null, cab: null } as const;

export const TIME_EFFECT_KINDS: ReadonlySet<string> = new Set([CHORUS_KIND, DELAY_KIND, GRANULAR_KIND, REVERB_KIND, TREMOLO_KIND]);
