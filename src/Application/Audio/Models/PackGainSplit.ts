import { MAX_PLAN_GAIN_DB } from "@/Application/Audio/Config/AudioPlanConfig";
import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";

export class PackGainSplit
{
  static apply(instrument: InstrumentPlan, trackGainDb: number, gainDb: number): number
  {
    if (gainDb === 0) {
      return trackGainDb;
    }

    const instrumentCorrection = Math.max(0, Math.min(gainDb, MAX_PLAN_GAIN_DB - instrument.gainDb));

    instrument.gainDb += instrumentCorrection;

    return trackGainDb + (gainDb - instrumentCorrection);
  }
}
