import { describe, expect, it } from "vitest";

import { PluginQualitySettings } from "@/Application/Plugins/Models/PluginQualitySettings";

describe("PluginQualitySettings", () => {
  it("keeps only known marks and kinds and forgets a mark taken off and kinds all turned on", () => {
    const stored = PluginQualitySettings.valid({ a: { quality: "pro", disabledKinds: ["piano", "nonsense"] }, b: { quality: "legendary" }, c: "pro" });
    const disabled = PluginQualitySettings.with(stored, "a", { disabledKinds: ["synth-lead", "piano"] });

    expect(stored).toEqual({ a: { quality: "pro", disabledKinds: ["piano"] } });
    expect(disabled).toEqual({ a: { quality: "pro", disabledKinds: ["piano", "synth-lead"] } });
    expect(PluginQualitySettings.with(PluginQualitySettings.with(disabled, "a", { quality: "none" }), "a", { disabledKinds: [] })).toEqual({});
  });
});
