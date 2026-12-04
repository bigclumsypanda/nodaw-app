import type { PluginArticulation, PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";

import { PLUGIN_ARTICULATION_LIMITS } from "../Config/PluginArticulationLimits";
import type { ReabankBank } from "../Types/ReabankBank";
import { ArticulationNameMatcher } from "./ArticulationNameMatcher";
import { PluginArticulationMapCodec } from "./PluginArticulationMapCodec";

export class ReabankMapBuilder
{
  static build(bank: ReabankBank): { readonly map: PluginArticulationMap; readonly unmatched: readonly string[]; readonly skippedEvents: number }
  {
    const articulations: Record<string, PluginArticulation> = {};
    const unmatched: string[] = [];
    let skippedEvents = 0;

    for (const articulation of bank.articulations) {
      const name = ArticulationNameMatcher.match(articulation.name, articulation.icon);

      skippedEvents += articulation.skipped;

      if (name === null || Object.hasOwn(articulations, name) || articulation.outputs.length === 0) {
        unmatched.push(articulation.name);
        continue;
      }

      articulations[name] = { title: PluginArticulationMapCodec.title(articulation.name), outputs: articulation.outputs.slice(0, PLUGIN_ARTICULATION_LIMITS.maxOutputs) };
    }

    return { map: { articulations, defaultName: Object.keys(articulations)[0] ?? null, source: "reabank" }, unmatched, skippedEvents };
  }
}
