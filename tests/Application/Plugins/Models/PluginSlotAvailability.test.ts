import { describe, expect, it } from "vitest";

import { PluginSlotAvailability } from "@/Application/Plugins/Models/PluginSlotAvailability";
import type { InstalledPlugin } from "@/Application/Ports/Interfaces/InstalledPlugin";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

describe("PluginSlotAvailability", () => {
  it("names the plugin of a bus or master slot that is not installed here", () => {
    const score = ScoreParser.parse({
      text:
        "song tempo=120\nform A:1\nplugin glue = org.test.glue\nplugin lim = org.test.lim\ntrack lead sound=synth/warm-pad role=lead\nfx master = comp | plugin glue/default | plugin lim/default\n",
    });

    const installed = new Map<string, InstalledPlugin>([["org.test.lim", { id: "org.test.lim", name: "Lim", vendor: "", version: "1", format: "clap", file: "/lim.clap", kind: "effect" }]]);
    const slots = score.effects[0]?.slots ?? [];

    expect(slots.map((slot) => PluginSlotAvailability.missing(score, slot, installed))).toEqual([null, { pluginId: "org.test.glue" }, null]);
  });
});
