import type { CompressorParams } from "@/Application/Audio/Types/CompressorParams";
import type { DelaySync } from "@/Application/Audio/Types/DelaySync";
import type { Eq3Params } from "@/Application/Audio/Types/Eq3Params";
import type { HpfParams } from "@/Application/Audio/Types/HpfParams";
import type { LimiterParams } from "@/Application/Audio/Types/LimiterParams";
import type { ReverbParams } from "@/Application/Audio/Types/ReverbParams";

// Insert kinds shared with the Rust FX factory (`fx::LOUDNESS_GAIN` and the kinds below).
export const LOUDNESS_GAIN_KIND = "loudnessGain";

export const HPF_KIND = "hpf";
export const EQ3_KIND = "eq3";
export const PEQ_KIND = "peq";
export const COMPRESSOR_KIND = "compressor";
export const REVERB_KIND = "reverb";
export const DELAY_KIND = "delay";
export const LIMITER_KIND = "limiter";
export const SATURATION_KIND = "saturation";
export const TRANSIENT_KIND = "transient";
export const CHORUS_KIND = "chorus";
export const TREMOLO_KIND = "tremolo";
export const AIRWINDOWS_KIND = "airwindows";
export const GRANULAR_KIND = "granular";
export const AMP_KIND = "amp";
export const CAB_KIND = "cab";
export const STEREO_IMAGE_KIND = "stereoImage";
export const SOFT_CLIP_KIND = "softClip";

export interface LoudnessTargetPreset
{
  readonly targetLufs: number;
  readonly truePeakDb: number;
  readonly loudnessGainDb: number;
}

const STREAMING_LOUDNESS_GAIN_DB = 2.4;

export const LOUDNESS_TARGET_PRESETS: Readonly<Record<string, LoudnessTargetPreset>> = {
  streaming: { targetLufs: -14, truePeakDb: -1, loudnessGainDb: STREAMING_LOUDNESS_GAIN_DB },
  game: { targetLufs: -18, truePeakDb: -1, loudnessGainDb: STREAMING_LOUDNESS_GAIN_DB - 4 },
  trailer: { targetLufs: -12, truePeakDb: -1, loudnessGainDb: STREAMING_LOUDNESS_GAIN_DB + 2 },
  ebu: { targetLufs: -23, truePeakDb: -1, loudnessGainDb: STREAMING_LOUDNESS_GAIN_DB - 9 },
  youtube: { targetLufs: -14, truePeakDb: -1, loudnessGainDb: STREAMING_LOUDNESS_GAIN_DB },
  apple: { targetLufs: -16, truePeakDb: -1, loudnessGainDb: STREAMING_LOUDNESS_GAIN_DB - 2 },
};

export const DEFAULT_LOUDNESS_TARGET = "streaming";

export interface ChannelChainSpec
{
  readonly hpf: HpfParams | null;
  readonly eq: Eq3Params | null;
  readonly compressor: CompressorParams | null;
}

function channelCompressor(thresholdDb: number, ratio: number, attackMs: number, releaseMs: number): CompressorParams
{
  return { thresholdDb, ratio, attackMs, releaseMs, kneeDb: 6, makeupDb: 0, mix: 1, sidechain: null };
}

export const ROLE_CHANNEL_CHAIN: Readonly<Record<string, ChannelChainSpec>> = {
  bass: {
    hpf: null,
    eq: null,
    compressor: channelCompressor(-9, 2.5, 10, 150),
  },
  pad: {
    hpf: { cutoffHz: 80, resonance: 0.71 },
    eq: { lowGainDb: 0, lowHz: 120, midGainDb: -2, midHz: 350, midQ: 0.9, highGainDb: 0, highHz: 8_000 },
    compressor: channelCompressor(-9, 2, 20, 200),
  },
  keys: {
    hpf: { cutoffHz: 60, resonance: 0.71 },
    eq: null,
    compressor: channelCompressor(-9, 2, 15, 180),
  },
  lead: {
    hpf: { cutoffHz: 120, resonance: 0.71 },
    eq: { lowGainDb: 0, lowHz: 120, midGainDb: 1.5, midHz: 2_500, midQ: 0.9, highGainDb: 0, highHz: 8_000 },
    compressor: channelCompressor(-9, 2.5, 8, 120),
  },
  arp: {
    hpf: { cutoffHz: 150, resonance: 0.71 },
    eq: null,
    compressor: channelCompressor(-9, 2.5, 5, 100),
  },
  fx: {
    hpf: { cutoffHz: 30, resonance: 0.71 },
    eq: null,
    compressor: null,
  },
};

export const DRUMS_BUS_COMPRESSOR: CompressorParams = {
  thresholdDb: -12,
  ratio: 2.5,
  attackMs: 12,
  releaseMs: 150,
  kneeDb: 6,
  makeupDb: 0,
  mix: 1,
  sidechain: null,
};

export const FX_BUS_REVERB: ReverbParams = {
  space: "plate-dark",
  room: 0.5,
  mix: 1,
  predelayFrames: 960,
  lowCutHz: 180,
  highCutHz: 12_000,
};

export const MASTER_EQ: Eq3Params = {
  lowGainDb: 1,
  lowHz: 90,
  midGainDb: -1,
  midHz: 300,
  midQ: 0.7,
  highGainDb: 1,
  highHz: 10_000,
};

export const MASTER_GLUE_COMPRESSOR: CompressorParams = {
  thresholdDb: -9,
  ratio: 1.5,
  attackMs: 30,
  releaseMs: 250,
  kneeDb: 6,
  makeupDb: 0,
  mix: 1,
  sidechain: null,
};

export const MASTER_LIMITER_RELEASE_MS = 120;
export const MASTER_LIMITER_LOOKAHEAD_MS = 3;

export const DRIVE_MAX_DB = 18;

export const WIDTH_CHORUS_VOICES = 3;
export const WIDTH_CHORUS_RATE_HZ = 0.5;
export const WIDTH_CHORUS_DEPTH_MS = 9;
export const WIDTH_CHORUS_MAX_MIX = 0.35;

export const PUNCH_SUSTAIN = -0.2;

export const BRIGHTNESS_TONE_HIGH_DB = 6;
export const BRIGHTNESS_TONE_HIGH_HZ = 3_000;
export const BRIGHTNESS_TONE_LOW_DB = 2;
export const BRIGHTNESS_TONE_LOW_HZ = 120;

export function brightnessToneEq(brightness: number): Eq3Params
{
  const tilt = (Math.max(0, Math.min(1, brightness)) - 0.5) * 2;

  return {
    lowGainDb: -tilt * BRIGHTNESS_TONE_LOW_DB,
    lowHz: BRIGHTNESS_TONE_LOW_HZ,
    midGainDb: 0,
    midHz: 1_000,
    midQ: 1,
    highGainDb: tilt * BRIGHTNESS_TONE_HIGH_DB,
    highHz: BRIGHTNESS_TONE_HIGH_HZ,
  };
}

export const WIDTH_LEVEL_COMPENSATION_DB = 3.0;

export function widthCompensationDb(width: number): number
{
  return Math.max(0, Math.min(1, width)) * WIDTH_LEVEL_COMPENSATION_DB;
}

export const ECHO_SYNC: DelaySync = "1/8D";
export const ECHO_FEEDBACK = 0.35;
export const ECHO_DAMPING = 0.35;
export const ECHO_MAX_MIX = 0.45;

export function echoCompensationDb(echo: number): number
{
  const mix = Math.max(0, Math.min(1, echo)) * ECHO_MAX_MIX;

  return mix >= 0.95 ? 26.0 : Math.min(26.0, -20 * Math.log10(1 - mix));
}

export const TEXTURE_GRAINS = { position: 0.45, size: 0.6, pitch: 0, density: 0.7, texture: 0.65, spread: 0.8, feedback: 0.35, reverb: 0.35, freeze: false } as const;
export const TEXTURE_MAX_MIX = 0.5;

export const TEXTURE_LEVEL_COMPENSATION_DB = -3.0;

export function textureCompensationDb(texture: number): number
{
  return Math.max(0, Math.min(1, texture)) * TEXTURE_LEVEL_COMPENSATION_DB;
}

export const MASTER_ROOM_RANGE: readonly [number, number] = [0, 1];

export const DUCK_THRESHOLD_DB = -24;
export const DUCK_RATIO = 4;
export const DUCK_ATTACK_MS = 10;
export const DUCK_RELEASE_MS = 180;
export const DUCK_KNEE_DB = 3;
export const DUCK_MAKEUP_DB = 0.7;

export const DUCK_ROLES: ReadonlySet<string> = new Set(["bass", "pad"]);

export function duckCompressor(source: string, amount: number): CompressorParams
{
  return {
    thresholdDb: DUCK_THRESHOLD_DB,
    ratio: DUCK_RATIO,
    attackMs: DUCK_ATTACK_MS,
    releaseMs: DUCK_RELEASE_MS,
    kneeDb: DUCK_KNEE_DB,
    makeupDb: DUCK_MAKEUP_DB,
    mix: Math.max(0, Math.min(1, amount)),
    sidechain: source,
  };
}

export function masterLimiter(truePeakDb: number): LimiterParams
{
  return {
    ceilingDb: truePeakDb,
    releaseMs: MASTER_LIMITER_RELEASE_MS,
    lookaheadMs: MASTER_LIMITER_LOOKAHEAD_MS,
  };
}
