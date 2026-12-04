import { FX_BUS_PREFIX, FX_CHAIN_BUSES, FX_MASTER_TARGET } from "@/Domain/Music/Score/Config/FxKinds";
import { FxChainTarget } from "@/Domain/Music/Score/Models/FxChainTarget";

import { FX_CHAIN_BUS_PLAN_IDS } from "../Config/AudioPlanConfig";
import type { PluginNodeRef } from "../Types/PluginNodeRef";

export class PluginNodes
{
  private static readonly NODE = /^(?:track:(.+?)|bus:([a-z-]+)|(master))(?:\/insert:(chain|fx\d+))?$/u;

  static owner(target: string): string
  {
    const chain = FxChainTarget.of(target);

    if (chain?.kind === "bus") {
      return `bus:${FX_CHAIN_BUS_PLAN_IDS[chain.bus]}`;
    }

    return chain?.kind === "master" ? FX_MASTER_TARGET : `track:${target}`;
  }

  static insert(target: string, insert: string): string
  {
    return `${PluginNodes.owner(target)}/insert:${insert}`;
  }

  static parse(node: string): PluginNodeRef | null
  {
    const match = PluginNodes.NODE.exec(node);

    if (match === null) {
      return null;
    }

    const [, track, planBus, master, insert] = match;
    const insertOrNull = insert ?? null;

    if (track !== undefined) {
      return { target: track, insert: insertOrNull };
    }

    if (master !== undefined) {
      return { target: FX_MASTER_TARGET, insert: insertOrNull };
    }

    const bus = FX_CHAIN_BUSES.find((name) => FX_CHAIN_BUS_PLAN_IDS[name] === planBus);

    return bus === undefined ? null : { target: `${FX_BUS_PREFIX}${bus}`, insert: insertOrNull };
  }
}
