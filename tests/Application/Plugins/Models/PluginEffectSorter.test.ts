import { describe, expect, it } from "vitest";

import { PluginEffectSorter } from "@/Application/Plugins/Models/PluginEffectSorter";

describe("PluginEffectSorter", () => {
  it("places an effect by its features, a known product, then its name words", () => {
    expect(PluginEffectSorter.typeOf({ name: "Some Box", features: ["fx", "delay"] })).toBe("delay");
    expect(PluginEffectSorter.typeOf({ name: "ValhallaSupermassive", features: ["fx"] })).toBe("reverb");
    expect(PluginEffectSorter.typeOf({ name: "NRR-1", features: ["fx"] })).toBe("distortion");
    expect(PluginEffectSorter.typeOf({ name: "Dragonfly Hall Reverb", features: ["fx"] })).toBe("reverb");
    expect(PluginEffectSorter.typeOf({ name: "Wider", features: ["fx"] })).toBe("utility");
  });
});
