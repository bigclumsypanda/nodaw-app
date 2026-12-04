import { describe, expect, it } from "vitest";

import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginShelves } from "@/Application/Plugins/Models/PluginShelves";
import { TONE_SCAN } from "@test/PluginIndexFixtures";
import { PIANOTEQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN } from "@test/QualityPluginScans";

const tone = TONE_SCAN.plugins[0]!;

const EFFECTS = {
  path: "/clap/effects.clap",
  plugins: [
    { ...tone, id: "test.hall", name: "Hall Space", kind: "effect" as const, features: ["audio-effect", "reverb", "stereo"] },
    { ...tone, id: "test.gate", name: "Gate Stereo", kind: "effect" as const, features: ["audio-effect", "stereo"] },
    { ...tone, id: "test.ab", name: "A/B Tester x2", kind: "effect" as const, features: ["audio-effect", "utility"] },
  ],
  presets: [],
};

function shelves(): PluginShelves
{
  const built = PluginIndexBuilder.build([TONE_SCAN, EFFECTS]);
  const index = new PluginIndex();

  index.replace(built.plugins, built.presets);

  return new PluginShelves(index, []);
}

describe("PluginShelves", () => {
  it("shelves instruments by preset category and effects by what they do, without measuring tools", () => {
    const plugins = shelves();
    const page = { offset: 0, limit: 10 };

    expect(plugins.summary()).toEqual([`- plugins/instruments (1): ${tone.name} (2 presets)`, "- plugins/effects (2): dynamics 1, reverb 1"]);

    const instrument = plugins.browse(["instruments", "test-tone"], page);

    expect(instrument?.kind === "shelves" ? instrument.shelves.map((shelf) => [shelf.path, shelf.count]) : []).toEqual([
      ["plugins/instruments/test-tone/leads", 1],
      ["plugins/instruments/test-tone/pads", 1],
    ]);

    const pads = plugins.browse(["instruments", "test-tone", "pads"], page);

    expect(pads?.kind === "sounds" ? pads.sounds.map((sound) => [sound.id, sound.about]) : []).toEqual([["plugin/test-tone/quiet", `${tone.name} — Pads — A soft pad`]]);

    const reverbs = plugins.browse(["effects", "reverb"], page);

    expect(reverbs?.kind === "sounds" ? reverbs.sounds.map((sound) => sound.id) : []).toEqual(["plugin/hall-space/default"]);
    expect(plugins.browse(["effects", "utility"], page)).toBeNull();
    expect(plugins.browse(["effects", "reverb", "more"], page)).toBeNull();
  });

  it("names the plugins the user marked, as the user's view, and none while nothing is marked", () => {
    const built = PluginIndexBuilder.build([PIANOTEQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN]);
    const index = new PluginIndex();

    index.replace(built.plugins, built.presets);

    expect(new PluginShelves(index, []).summary().some((line) => line.includes("the user marks"))).toBe(false);

    index.setQualityOverrides({ "com.modartt.pianoteq8": { quality: "pro" }, "org.surge-synth-team.surge-xt": { quality: "pro" }, "com.example.toy-synth": { quality: "basic" } });

    expect(new PluginShelves(index, []).summary().slice(-2)).toEqual([
      "- the user marks these plugins professional: Surge XT, Pianoteq",
      "- the user marks these plugins basic (ranked with the built-in synths): Toy Synth",
    ]);
  });
});
