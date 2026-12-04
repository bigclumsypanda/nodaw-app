import { GLUE_COLOURS, MASTER_SOFT_CLIP } from "@/Application/Audio/Config/AutoMasterConfig";
import {
  AIRWINDOWS_KIND,
  COMPRESSOR_KIND,
  EQ3_KIND,
  LIMITER_KIND,
  LOUDNESS_GAIN_KIND,
  MASTER_EQ,
  MASTER_GLUE_COMPRESSOR,
  masterLimiter,
  PEQ_KIND,
  SOFT_CLIP_KIND,
  STEREO_IMAGE_KIND,
} from "@/Application/Audio/Config/DefaultMixChainConfig";
import type { MasterChainOptions } from "@/Application/Audio/Interfaces/MasterChainOptions";
import type { InsertPlan } from "@/Application/Audio/Types/InsertPlan";
import type { MasterPlan } from "@/Application/Audio/Types/MasterPlan";

import { DefaultMixChain } from "./DefaultMixChain";

export class MasterChain
{
  static plan(options: MasterChainOptions): MasterPlan
  {
    const preset = DefaultMixChain.preset(options.target);
    const tail: InsertPlan[] = [{ kind: LOUDNESS_GAIN_KIND, params: { gainDb: options.loudnessDb } }];

    if (options.clip) {
      tail.push({ kind: SOFT_CLIP_KIND, params: MASTER_SOFT_CLIP });
    }

    tail.push({ kind: LIMITER_KIND, params: masterLimiter(preset.truePeakDb) });

    return { gainDb: 0, inserts: [...MasterChain.beforeLoudness(options), ...tail] };
  }

  static beforeLoudness(options: MasterChainOptions): InsertPlan[]
  {
    const tone: InsertPlan = options.tone === null ? { kind: EQ3_KIND, params: MASTER_EQ } : { kind: PEQ_KIND, params: { bands: options.tone } };
    const inserts: InsertPlan[] = [tone, { kind: COMPRESSOR_KIND, params: { ...MASTER_GLUE_COMPRESSOR, thresholdDb: MASTER_GLUE_COMPRESSOR.thresholdDb - options.glueShiftDb } }];
    const colour = GLUE_COLOURS[options.glue] ?? null;

    if (colour !== null) {
      inserts.push({ kind: AIRWINDOWS_KIND, params: colour });
    }

    if (options.monoBelowHz !== null || options.width !== 1) {
      inserts.push({ kind: STEREO_IMAGE_KIND, params: { monoBelowHz: options.monoBelowHz, width: options.width } });
    }

    return [...inserts, ...options.user];
  }
}
