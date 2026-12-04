import { describe, expect, it } from "vitest";

import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";
import { PluginSoundSummaries } from "@/Application/Plugins/Models/PluginSoundSummaries";

const control = (id: number, name: string, text: string | null, main: boolean): PluginControl => ({ id, name, group: "", value: 0.5, text, min: 0, max: 1, range: null, steps: null, main });

describe("PluginSoundSummaries", () => {
  it("names a slot's first two main controls in the plugin's words, loading each sound revision once", async () => {
    let revision = "1";
    let loads = 0;

    const summaries = new PluginSoundSummaries({
      revision: () => revision,
      details: () => {
        loads += 1;

        return Promise.resolve({
          id: "plugin/comp/default",
          plugin: "Comp",
          total: 3,
          params: [control(1, "Threshold", "-20.00 dB", true), control(2, "Ratio", null, true), control(3, "Knee", "6 dB", true)],
        });
      },
    });

    const heard = new Promise<void>((resolve) => summaries.subscribe(resolve));

    summaries.request("plugin/comp/default");
    summaries.request("plugin/comp/default");
    await heard;

    expect(summaries.get("plugin/comp/default")).toBe("Threshold -20.00 dB · Ratio 0.5");
    expect(loads).toBe(1);

    revision = "2";
    expect(summaries.get("plugin/comp/default")).toBeNull();
  });
});
