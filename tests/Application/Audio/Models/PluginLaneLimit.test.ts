import { describe, expect, it } from "vitest";

import { MAX_PLUGIN_PARAM_LANES } from "@/Application/Audio/Config/AudioPlanConfig";
import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import { PluginLaneLimit } from "@/Application/Audio/Models/PluginLaneLimit";
import type { AutomationLane } from "@/Application/Audio/Types/AutomationLane";

const lane = (slot: number, id: number): AutomationLane => ({ track: "lead", target: { insert: { slot, param: { pluginParam: { id } } } }, points: [{ frame: 0, value: 0.5, shape: "linear" }] });

describe("PluginLaneLimit", () => {
  it("keeps the first lanes of each plugin insert up to the engine's limit and reports the rest", () => {
    const warnings: RenderPlanWarning[] = [];
    const lanes = [...Array.from({ length: MAX_PLUGIN_PARAM_LANES + 2 }, (_, id) => lane(0, id)), lane(1, 0), { track: "lead", target: "gainDb" as const, points: [] }];
    const kept = PluginLaneLimit.apply(lanes, warnings);

    expect(kept).toHaveLength(MAX_PLUGIN_PARAM_LANES + 2);
    expect(warnings.map((warning) => warning.requested)).toEqual([`plugin parameter ${MAX_PLUGIN_PARAM_LANES}`, `plugin parameter ${MAX_PLUGIN_PARAM_LANES + 1}`]);
  });
});
