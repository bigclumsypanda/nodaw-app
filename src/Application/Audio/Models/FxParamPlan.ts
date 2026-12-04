import type { FxParamAddress } from "@/Domain/Music/Score/Types/FxParamAddress";

import type { AutomationParam } from "../Types/AutomationParam";

export class FxParamPlan
{
  private static readonly PARAMS: Readonly<Record<string, Readonly<Record<string, AutomationParam>>>> = {
    comp: { thr: "thresholdDb", ratio: "ratio", mix: "mix" },
    sat: { drive: "driveDb", mix: "mix" },
    delay: { mix: "mix", fb: "feedback" },
    chorus: { mix: "mix", depth: "depth" },
    tremolo: { depth: "depth" },
    reverb: { mix: "mix" },
  };

  static param(address: FxParamAddress): AutomationParam | null
  {
    if (address.pluginParam !== null) {
      return { pluginParam: { id: address.pluginParam } };
    }

    if (address.band !== null) {
      const band = address.band.index + (address.slot.params["hp"] === undefined ? 0 : 1);

      return address.band.field === "gain" ? { bandGainDb: { band } } : { bandHz: { band } };
    }

    return FxParamPlan.PARAMS[address.slot.kind]?.[address.param] ?? null;
  }

  static exponential(address: FxParamAddress): boolean
  {
    return address.band?.field === "hz";
  }
}
