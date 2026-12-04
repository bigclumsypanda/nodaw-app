import { describe, expect, it } from "vitest";

import { PlanPluginNodes } from "@/Application/Audio/Models/PlanPluginNodes";
import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";

describe("PlanPluginNodes", () => {
  it("lists the plugin instruments and inserts of tracks, buses and the master", () => {
    const clap = (node: string, pluginId: string) => ({ kind: "clapFx", params: { node, pluginId } });

    const plan = {
      tracks: [
        { id: "keys", instrument: { kind: "clap", params: { node: "track:keys", pluginId: "sfizz" } }, inserts: [clap("track:keys/insert:fx0", "echo"), { kind: "peq", params: {} }] },
        { id: "bass", instrument: { kind: "synth", params: {} }, inserts: [] },
      ],
      buses: [{ inserts: [clap("bus:drums/insert:fx0", "ott")] }],
      master: { inserts: [clap("master/insert:fx0", "limiter")] },
    } as unknown as RenderPlan;

    expect(PlanPluginNodes.of(plan)).toEqual([
      { node: "track:keys", plugin: "sfizz" },
      { node: "track:keys/insert:fx0", plugin: "echo" },
      { node: "bus:drums/insert:fx0", plugin: "ott" },
      { node: "master/insert:fx0", plugin: "limiter" },
    ]);
  });
});
