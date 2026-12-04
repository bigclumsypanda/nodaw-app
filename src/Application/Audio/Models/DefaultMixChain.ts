import type { BusReverbBinding } from "@/Application/Audio/Interfaces/BusReverbBinding";
import type { SoundShapingOptions, TrackChainOptions } from "@/Application/Audio/Interfaces/TrackChainOptions";
import type { BusPlan } from "@/Application/Audio/Types/BusPlan";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { ReverbSpace } from "@/Application/Audio/Types/ReverbSpace";

import { DRUMS_BUS_ID, FX_BUS_ID, MUSIC_BUS_ID, PLAN_SAMPLE_RATE, ROOM_BUS_ID } from "../Config/AudioPlanConfig";
import { AUTOMIX_BYPASSED_RATIO, OPEN_HPF_HZ } from "../Config/AutoMixConfig";
import {
  brightnessToneEq,
  CHORUS_KIND,
  COMPRESSOR_KIND,
  DEFAULT_LOUDNESS_TARGET,
  DELAY_KIND,
  DRIVE_MAX_DB,
  DRUMS_BUS_COMPRESSOR,
  duckCompressor,
  ECHO_DAMPING,
  ECHO_FEEDBACK,
  ECHO_MAX_MIX,
  ECHO_SYNC,
  EQ3_KIND,
  FX_BUS_REVERB,
  GRANULAR_KIND,
  HPF_KIND,
  LOUDNESS_TARGET_PRESETS,
  MASTER_ROOM_RANGE,
  PUNCH_SUSTAIN,
  REVERB_KIND,
  ROLE_CHANNEL_CHAIN,
  SATURATION_KIND,
  TEXTURE_GRAINS,
  TEXTURE_MAX_MIX,
  TRANSIENT_KIND,
  WIDTH_CHORUS_DEPTH_MS,
  WIDTH_CHORUS_MAX_MIX,
  WIDTH_CHORUS_RATE_HZ,
  WIDTH_CHORUS_VOICES,
} from "../Config/DefaultMixChainConfig";
import type { LoudnessTargetPreset } from "../Config/DefaultMixChainConfig";
import {
  DEFAULT_REVERB_BPM,
  DEFAULT_REVERB_ROOM,
  FX_BUS_REVERB_KEYS,
  REVERB_PREDELAY_NOTE_FRACTION,
  REVERB_PREDELAY_RANGE_MS,
  REVERB_RETURN_CUT_RANGE_HZ,
  REVERB_RETURN_HIGH_CUT_HZ,
  REVERB_RETURN_LOW_CUT_HZ,
  REVERB_SPACES,
  ROOM_BUS_REVERB_KEYS,
} from "../Config/ReverbSpacesConfig";
import { BITCRUSH_KIND, crushParams, FILTER_KIND, GATE_KIND, gateParams, lowcutParams, lowpassParams, STUTTER_KIND, stutterParams } from "../Config/SoundShapingConfig";

export class DefaultMixChain
{
  private static readonly NO_TRACK_OPTIONS: TrackChainOptions = {
    drive: null,
    width: null,
    punch: null,
    duck: null,
    duckSource: null,
    brightnessTone: null,
    echo: null,
    texture: null,
    tempo: 120,
    shaping: null,
  };

  static preset(target: string | null | undefined): LoudnessTargetPreset
  {
    return LOUDNESS_TARGET_PRESETS[target ?? DEFAULT_LOUDNESS_TARGET] ?? LOUDNESS_TARGET_PRESETS[DEFAULT_LOUDNESS_TARGET]!;
  }

  static trackInserts(role: string, options: TrackChainOptions = DefaultMixChain.NO_TRACK_OPTIONS): InsertPlan[]
  {
    const spec = ROLE_CHANNEL_CHAIN[role];
    const inserts: InsertPlan[] = [];
    const shaping = options.shaping;

    if (shaping !== null && shaping.gate !== null) {
      inserts.push({ kind: GATE_KIND, params: gateParams(shaping.gate) });
    }

    if (spec !== undefined) {
      if (spec.hpf !== null) {
        inserts.push({ kind: HPF_KIND, params: options.ownLowCut === true ? { ...spec.hpf, cutoffHz: OPEN_HPF_HZ } : spec.hpf });
      }

      if (spec.eq !== null) {
        inserts.push({ kind: EQ3_KIND, params: spec.eq });
      }

      if (spec.compressor !== null) {
        inserts.push({ kind: COMPRESSOR_KIND, params: options.ownCompressor === true ? { ...spec.compressor, ratio: AUTOMIX_BYPASSED_RATIO } : spec.compressor });
      }
    }

    const brightnessTone = options.brightnessTone;

    if (brightnessTone !== null && brightnessTone !== 0.5) {
      inserts.push({ kind: EQ3_KIND, params: brightnessToneEq(brightnessTone) });
    }

    const punch = options.punch;

    if (punch !== null && punch > 0) {
      inserts.push({
        kind: TRANSIENT_KIND,
        params: { attack: punch, sustain: PUNCH_SUSTAIN * punch, outputDb: 0 },
      });
    }

    const drive = options.drive;

    if (drive !== null && drive > 0) {
      inserts.push({
        kind: SATURATION_KIND,
        params: { driveDb: drive * DRIVE_MAX_DB, tone: 0, mix: 1 },
      });
    }

    if (shaping !== null && shaping.crush !== null) {
      inserts.push({ kind: BITCRUSH_KIND, params: crushParams(shaping.crush) });
    }

    const width = options.width;

    if (width !== null && width > 0) {
      inserts.push({
        kind: CHORUS_KIND,
        params: {
          voices: WIDTH_CHORUS_VOICES,
          rateHz: WIDTH_CHORUS_RATE_HZ,
          depthMs: WIDTH_CHORUS_DEPTH_MS,
          spread: width,
          mix: WIDTH_CHORUS_MAX_MIX * width,
        },
      });
    }

    const echo = options.echo;

    if (echo !== null && echo > 0) {
      inserts.push({
        kind: DELAY_KIND,
        params: {
          frames: 24_000,
          feedback: ECHO_FEEDBACK,
          mix: ECHO_MAX_MIX * echo,
          damping: ECHO_DAMPING,
          pingPong: true,
          sync: ECHO_SYNC,
          bpm: options.tempo,
        },
      });
    }

    const texture = options.texture;

    if (texture !== null && texture > 0) {
      inserts.push({ kind: GRANULAR_KIND, params: { ...TEXTURE_GRAINS, mix: TEXTURE_MAX_MIX * texture } });
    }

    if (shaping !== null) {
      inserts.push(...DefaultMixChain.shapingTail(shaping, options.tempo));
    }

    const duck = options.duck;

    if (duck !== null && duck > 0 && options.duckSource !== null) {
      inserts.push({ kind: COMPRESSOR_KIND, params: duckCompressor(options.duckSource, duck) });
    }

    return inserts;
  }

  private static shapingTail(shaping: SoundShapingOptions, tempo: number): InsertPlan[]
  {
    const inserts: InsertPlan[] = [];

    if (shaping.stutter !== null) {
      inserts.push({ kind: STUTTER_KIND, params: stutterParams(shaping.stutter, shaping.stutterRate, shaping.stutterMode, tempo) });
    }

    if (shaping.lowcut !== null) {
      inserts.push({ kind: FILTER_KIND, params: lowcutParams(shaping.lowcut) });
    }

    if (shaping.filter !== null) {
      inserts.push({ kind: FILTER_KIND, params: lowpassParams(shaping.filter) });
    }

    return inserts;
  }

  static buses(master: Readonly<Record<string, string>> = {}, bpm: number = DEFAULT_REVERB_BPM, roomBus = false, chains: Readonly<Record<string, readonly InsertPlan[]>> = {}): BusPlan[]
  {
    const buses: BusPlan[] = [
      { id: MUSIC_BUS_ID, gainDb: 0, pan: 0, mute: false, output: "master", inserts: [] },
      { id: DRUMS_BUS_ID, gainDb: 0, pan: 0, mute: false, output: "master", inserts: [{ kind: COMPRESSOR_KIND, params: DRUMS_BUS_COMPRESSOR }] },
      { id: FX_BUS_ID, gainDb: -6, pan: 0, mute: false, output: "master", inserts: [DefaultMixChain.busReverb(master, bpm, FX_BUS_REVERB_KEYS)] },
    ];

    if (roomBus) {
      buses.push({ id: ROOM_BUS_ID, gainDb: -6, pan: 0, mute: false, output: "master", inserts: [DefaultMixChain.busReverb(master, bpm, ROOM_BUS_REVERB_KEYS)] });
    }

    return buses.map((bus) => ({ ...bus, inserts: [...bus.inserts, ...(chains[bus.id] ?? [])] }));
  }

  private static busReverb(master: Readonly<Record<string, string>>, bpm: number, keys: BusReverbBinding): InsertPlan
  {
    const requested = master[keys.space];
    const predelayFrames = DefaultMixChain.reverbPredelayFrames(bpm);

    const space = requested !== undefined && requested in REVERB_SPACES ? (requested as ReverbSpace) : keys.defaultSpace;

    return {
      kind: REVERB_KIND,
      params: {
        ...FX_BUS_REVERB,
        space,
        room: DefaultMixChain.clampedParam(master[keys.room], MASTER_ROOM_RANGE, DEFAULT_REVERB_ROOM),
        predelayFrames,
        lowCutHz: DefaultMixChain.clampedParam(master[keys.lowCut], REVERB_RETURN_CUT_RANGE_HZ, REVERB_RETURN_LOW_CUT_HZ),
        highCutHz: DefaultMixChain.clampedParam(master[keys.highCut], REVERB_RETURN_CUT_RANGE_HZ, REVERB_RETURN_HIGH_CUT_HZ),
      },
    };
  }

  private static reverbPredelayFrames(bpm: number): number
  {
    const [low, high] = REVERB_PREDELAY_RANGE_MS;
    const beatMs = 60_000 / (bpm > 0 ? bpm : DEFAULT_REVERB_BPM);
    const ms = Math.max(low, Math.min(high, beatMs * REVERB_PREDELAY_NOTE_FRACTION));

    return Math.round((ms / 1000) * PLAN_SAMPLE_RATE);
  }

  private static clampedParam(value: string | undefined, [min, max]: readonly [number, number], fallback: number): number
  {
    const parsed = Number.parseFloat(value ?? "");

    return Number.isFinite(parsed) ? Math.max(min, Math.min(max, parsed)) : fallback;
  }
}
