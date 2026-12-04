import { MAX_PLUGIN_PARAM_LANES } from "../Config/AudioPlanConfig";
import type { RenderPlanWarning } from "../Interfaces/RenderPlanWarning";
import type { AutomationLane } from "../Types/AutomationLane";

export class PluginLaneLimit
{
  static apply(lanes: readonly AutomationLane[], warnings: RenderPlanWarning[]): AutomationLane[]
  {
    const counts = new Map<string, number>();

    return lanes.filter((lane) => {
      const target = lane.target;

      if (typeof target !== "object" || !("insert" in target) || typeof target.insert.param !== "object" || !("pluginParam" in target.insert.param)) {
        return true;
      }

      const key = `${lane.scope ?? "track"}\u0000${lane.track}\u0000${target.insert.slot}`;
      const count = (counts.get(key) ?? 0) + 1;

      counts.set(key, count);

      if (count <= MAX_PLUGIN_PARAM_LANES) {
        return true;
      }

      warnings.push({
        kind: "fx",
        track: lane.track,
        requested: `plugin parameter ${target.insert.param.pluginParam.id}`,
        resolved: "",
        reason: "unknown-effect",
        message: `${lane.track}: a plugin effect takes at most ${MAX_PLUGIN_PARAM_LANES} automated parameters; parameter ${target.insert.param.pluginParam.id} is not automated.`,
      });

      return false;
    });
  }
}
