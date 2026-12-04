import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";
import { FxParamTarget } from "@/Domain/Music/Score/Models/FxParamTarget";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { FX_CHAIN_BUS_PLAN_IDS } from "../Config/AudioPlanConfig";
import { LOUDNESS_GAIN_KIND } from "../Config/DefaultMixChainConfig";
import { filterCutoffHz, lowcutHz } from "../Config/SoundShapingConfig";
import type { MixLaneChain } from "../Interfaces/MixLaneChain";
import type { PlacedLaneTarget } from "../Interfaces/PlacedLaneTarget";
import type { RenderPlan } from "../Types/RenderPlan";
import { FxParamPlan } from "./FxParamPlan";

export class MixLaneTargets
{
  static resolve(score: Score, target: string, chain: MixLaneChain, plan: RenderPlan): PlacedLaneTarget | null
  {
    const owner = FxChainTarget.of(chain.owner);
    const bus = owner?.kind === "bus" ? plan.buses.find((candidate) => candidate.id === FX_CHAIN_BUS_PLAN_IDS[owner.bus]) : undefined;

    if (owner === null || owner.kind === "track" || (owner.kind === "bus" && bus === undefined)) {
      return null;
    }

    const inserts = bus?.inserts ?? plan.master.inserts;
    const loudness = inserts.findIndex((insert) => insert.kind === LOUDNESS_GAIN_KIND);
    const end = bus !== undefined || loudness === -1 ? inserts.length : loudness;
    const start = end - chain.inserts.length;
    const id = bus?.id ?? "master";
    const scope = bus === undefined ? "master" : "bus";

    const cutoff = (index: number | null, value: (value: number) => number): PlacedLaneTarget | null => {
      const slot = index === null ? -1 : start + index;

      return slot < 0 || slot > 255 ? null : { owner: id, scope, target: { insert: { slot, param: "cutoffHz" } }, exp: true, value };
    };

    switch (target) {
      case "level":
        return { owner: id, scope, target: "gainDb", exp: false, value: (value) => (bus?.gainDb ?? plan.master.gainDb) + value };
      case "filter":
        return cutoff(chain.filter, filterCutoffHz);
      case "lowcut":
        return cutoff(chain.lowcut, lowcutHz);
      default:
        break;
    }

    if (!FxParamTarget.is(target)) {
      return null;
    }

    const address = FxParamTarget.resolve(target, score.effects.find((candidate) => candidate.target === chain.owner));
    const index = typeof address === "string" ? undefined : chain.fxSlots.get(address.index);
    const param = typeof address === "string" ? null : FxParamPlan.param(address);
    const slot = index === undefined ? -1 : start + index;

    if (typeof address === "string" || param === null || slot < 0 || slot > 255) {
      return null;
    }

    return { owner: id, scope, target: { insert: { slot, param } }, exp: FxParamPlan.exponential(address), value: (value) => value };
  }
}
