import type { PluginArticulation, PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";

import type { PluginKeyswitchEntry } from "../Types/PluginKeyswitchEntry";
import { ArticulationNameMatcher } from "./ArticulationNameMatcher";
import { PluginArticulationMapCodec } from "./PluginArticulationMapCodec";

export class KeyswitchMapBuilder
{
  static build(keyswitches: readonly PluginKeyswitchEntry[], source: PluginArticulationMap["source"] = "vst3"): { readonly map: PluginArticulationMap; readonly unmatched: readonly string[] }
  {
    const articulations: Record<string, PluginArticulation> = {};
    const unmatched: string[] = [];

    for (const keyswitch of keyswitches) {
      const playable = keyswitch.kind === "noteOn" || keyswitch.kind === "keyRange";
      const name = playable ? ArticulationNameMatcher.match(keyswitch.title, keyswitch.shortTitle) : null;

      if (name === null || Object.hasOwn(articulations, name)) {
        unmatched.push(keyswitch.title === "" ? `key ${keyswitch.key}` : keyswitch.title);
        continue;
      }

      articulations[name] = {
        title: PluginArticulationMapCodec.title(keyswitch.title),
        outputs: [{ type: "note", key: keyswitch.key, velocity: 100, channel: 0, hold: keyswitch.kind === "keyRange" }],
      };
    }

    return { map: { articulations, defaultName: Object.keys(articulations)[0] ?? null, source }, unmatched };
  }
}
