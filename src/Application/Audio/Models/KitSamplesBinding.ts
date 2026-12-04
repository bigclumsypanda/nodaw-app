import type { InstrumentPlan } from "@/Application/Audio/Types/InstrumentPlan";
import type { KitParams } from "@/Application/Audio/Types/KitParams";

export class KitSamplesBinding
{
  static bind(instrument: InstrumentPlan, path: string): KitParams
  {
    const params = instrument.params as KitParams;

    return { ...params, samples: { ...params.samples, path } };
  }
}
