import { describe, expect, it } from "vitest";

import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginNameMatch } from "@/Application/Plugins/Models/PluginNameMatch";
import { PluginPresetSearch } from "@/Application/Plugins/Models/PluginPresetSearch";
import { TONE_SCAN } from "@test/PluginIndexFixtures";

const DESCRIPTORS = { lufs: -20, centroidHz: 600, attackMs: 200, sustainDb: -3, width: 0.4, noisiness: 0.05, crestDb: 8 };

describe("PluginIndexBuilder", () => {
  it("names presets plugin/<plugin>/<preset> with a role from their folder and keeps measurements across a rescan", () => {
    const first = PluginIndexBuilder.build([TONE_SCAN]);

    expect(first.plugins.map((plugin) => [plugin.slug, plugin.status])).toEqual([["test-tone", "ok"]]);

    expect(first.presets.map((preset) => [preset.id, preset.category, preset.role])).toEqual([
      ["plugin/test-tone/loud", "Leads", "lead"],
      ["plugin/test-tone/quiet", "Pads", "pad"],
    ]);

    const measured = first.presets.map((preset) => (preset.loadKey === "quiet" ? { ...preset, descriptors: DESCRIPTORS } : preset));
    const again = PluginIndexBuilder.build([TONE_SCAN], measured);

    expect(again.presets.find((preset) => preset.loadKey === "quiet")?.descriptors).toEqual(DESCRIPTORS);
  });

  it("lists a preset file once when the plugin is installed twice", () => {
    const copy = { ...TONE_SCAN, path: `${TONE_SCAN.path}.copy` };

    expect(PluginIndexBuilder.build([TONE_SCAN, copy]).presets.map((preset) => preset.id)).toEqual(["plugin/test-tone/loud", "plugin/test-tone/quiet"]);
  });

  it("measures a preset file again once it changes", () => {
    const stamped = (fileStamp: string): typeof TONE_SCAN => ({ ...TONE_SCAN, presets: TONE_SCAN.presets.map((preset) => ({ ...preset, fileStamp })) });
    const measured = PluginIndexBuilder.build([stamped("100:1")]).presets.map((preset) => ({ ...preset, descriptors: DESCRIPTORS }));

    expect(PluginIndexBuilder.build([stamped("100:1")], measured).presets.map((preset) => preset.descriptors)).toEqual([DESCRIPTORS, DESCRIPTORS]);
    expect(PluginIndexBuilder.build([stamped("120:2")], measured).presets.map((preset) => preset.descriptors)).toEqual([null, null]);
  });

  it("names a preset that its plugin names by its whole path by the last part", () => {
    const pathNamed = { ...TONE_SCAN, presets: [{ ...TONE_SCAN.presets[0]!, name: String.raw`C:\Users\me\Documents\u-he\Tone.data\Presets\6 Pads\Aerial Sweep` }] };
    const [preset] = PluginIndexBuilder.build([pathNamed]).presets;

    expect([preset?.id, preset?.name]).toEqual(["plugin/test-tone/aerial-sweep", "Aerial Sweep"]);
  });

  it("keeps preset ids unique and guesses roles in priority order", () => {
    const twins = { ...TONE_SCAN, presets: [TONE_SCAN.presets[0]!, { ...TONE_SCAN.presets[0]!, file: "/presets/Tone/Pads/Quiet 2.tone", key: "quiet-2" }] };

    expect(PluginIndexBuilder.build([twins]).presets.map((preset) => preset.id)).toEqual(["plugin/test-tone/quiet", "plugin/test-tone/quiet-2"]);
    expect(PluginIndexBuilder.role("Plucks", [], "Bass Pluck")).toBe("bass");
    expect(PluginIndexBuilder.role(null, [], "Init")).toBeNull();
  });

  it("keeps measuring tools and plugins without audio output out of the offers but lets a song play them", () => {
    const tone = TONE_SCAN.plugins[0]!;

    const tools = {
      path: "/clap/tools.clap",
      plugins: [
        { ...tone, id: "test.ab-tester", name: "A/B Tester x2 Stereo", kind: "effect" as const, features: ["audio-effect", "utility", "stereo"] },
        { ...tone, id: "test.spectrum", name: "Spectrum View", kind: "effect" as const, features: ["analyzer", "utility"] },
        { ...tone, id: "test.crossover", name: "Crossover Stereo x8", kind: "effect" as const, features: ["audio-effect", "utility", "stereo"] },
        { ...tone, id: "test.guitar-tuner", name: "GuitarTuner", kind: "effect" as const, features: ["fx"] },
        { ...tone, id: "test.silent", name: "Bronze Box", kind: "effect" as const, features: ["fx"], audioOutputs: [] },
      ],
      presets: [],
    };

    const built = PluginIndexBuilder.build([tools]);
    const index = new PluginIndex();

    index.replace(built.plugins, built.presets);

    expect(built.plugins.map((plugin) => [plugin.id, plugin.measuring])).toEqual([["test.ab-tester", true], ["test.spectrum", true], ["test.crossover", false], ["test.guitar-tuner", true], [
      "test.silent",
      true,
    ]]);

    expect(built.plugins.map((plugin) => index.offered(plugin.id))).toEqual([false, false, true, false, false]);
    expect(index.usable("test.ab-tester")).toBe(true);
  });
});

describe("VST3 in the index", () => {
  it("offers a plugin without presets by its initial state and prefers a CLAP build over its VST3 twin", () => {
    const clap = { ...TONE_SCAN, presets: [] };

    const vst3 = {
      path: "/vst3/Test Tone.vst3",
      plugins: [{ ...TONE_SCAN.plugins[0]!, id: "vst3.0123456789ABCDEF0123456789ABCDEF", format: "vst3" as const, vendor: `${TONE_SCAN.plugins[0]!.vendor} VST3` }],
      presets: [],
    };

    const built = PluginIndexBuilder.build([clap, vst3]);
    const index = new PluginIndex();

    expect(built.presets.map((preset) => [preset.id, preset.location, preset.loadKey])).toEqual([
      ["plugin/test-tone/default", null, null],
      ["plugin/test-tone-2/default", null, null],
    ]);

    index.replace(built.plugins, built.presets);

    expect(PluginPresetSearch.search(index, { text: "", role: null, limit: 10 }).map((preset) => preset.id)).toEqual(["plugin/test-tone/default"]);

    index.setDisabled([TONE_SCAN.plugins[0]!.id]);

    expect(PluginPresetSearch.search(index, { text: "", role: null, limit: 10 }).map((preset) => preset.id)).toEqual(["plugin/test-tone-2/default"]);
  });

  it("offers the presets only a hidden VST3 twin has, under its CLAP build and loaded by the VST3 build", () => {
    const pluginId = TONE_SCAN.plugins[0]!.id;
    const vst3Id = "vst3.0123456789ABCDEF0123456789ABCDEF";
    const program = (name: string) => ({ name, file: null, key: `program:${name}`, pluginIds: [vst3Id], features: [], creators: [], description: null });
    const clap = { ...TONE_SCAN, presets: [{ ...TONE_SCAN.presets[0]!, name: "Init" }] };

    const vst3 = {
      path: "/vst3/Test Tone.vst3",
      plugins: [{ ...TONE_SCAN.plugins[0]!, id: vst3Id, format: "vst3" as const }],
      presets: [program("Init"), program("E.Piano 1"), program("Brass 1")],
    };

    const built = PluginIndexBuilder.build([clap, vst3]);
    const index = new PluginIndex();

    index.replace(built.plugins, built.presets);

    const offered = PluginPresetSearch.search(index, { text: "", role: null, limit: 10 });

    expect(offered.map((preset) => [preset.id, preset.pluginId])).toEqual([
      ["plugin/test-tone-2/brass-1", vst3Id],
      ["plugin/test-tone-2/e-piano-1", vst3Id],
      ["plugin/test-tone/init", pluginId],
    ]);

    expect(offered.map((preset) => index.presetHost(preset))).toEqual([pluginId, pluginId, pluginId]);
    expect(index.presetOffered({ id: "plugin/test-tone-2/init" })).toBe(false);

    index.setDisabled([pluginId]);

    expect(PluginPresetSearch.search(index, { text: "", role: null, limit: 10 }).map((preset) => index.presetHost(preset))).toEqual([vst3Id, vst3Id, vst3Id]);
  });

  it("plays a native build over the same plugin bridged from Windows, and offers a bridged plugin's VST3 build over its CLAP twin", () => {
    const bridgedClap = { ...TONE_SCAN, path: "/home/u/.clap/yabridge/Test Tone.clap", bridge: "yabridge" };
    const native = { ...TONE_SCAN, path: "/plugins/Test Tone.clap" };

    const bridgedVst3 = {
      path: "/home/u/.vst3/yabridge/Test Tone.vst3",
      bridge: "yabridge",
      plugins: [{ ...TONE_SCAN.plugins[0]!, id: "vst3.0123456789ABCDEF0123456789ABCDEF", format: "vst3" as const }],
      presets: [],
    };

    expect(PluginIndexBuilder.build([bridgedClap, native]).plugins.map((plugin) => [plugin.path, plugin.bridged])).toEqual([["/plugins/Test Tone.clap", false]]);

    const built = PluginIndexBuilder.build([bridgedClap, bridgedVst3]);
    const index = new PluginIndex();

    index.replace(built.plugins, built.presets);

    expect(built.plugins.map((plugin) => [plugin.format, index.offered(plugin.id)])).toEqual([["clap", false], ["vst3", true]]);

    const nativeVst3 = { ...bridgedVst3, path: "/plugins/Test Tone.vst3", bridge: undefined };
    const mixed = PluginIndexBuilder.build([bridgedClap, nativeVst3]);

    index.replace(mixed.plugins, mixed.presets);

    expect(mixed.plugins.map((plugin) => [plugin.format, plugin.bridged, index.offered(plugin.id)])).toEqual([["clap", true, false], ["vst3", false, true]]);
  });

  it("finds a synthetic default or a silent preset by name only, after the finished sounds", () => {
    const silence = { lufs: null, centroidHz: null, attackMs: 0, sustainDb: -120, width: 0, noisiness: 0, crestDb: null };
    const empty = PluginIndexBuilder.build([{ ...TONE_SCAN, presets: [] }]);
    const index = new PluginIndex();
    const ids = (text: string): string[] => PluginPresetSearch.search(index, { text, role: null, limit: 8 }).map((preset) => preset.id);

    index.replace(empty.plugins, empty.presets.map((preset) => ({ ...preset, descriptors: silence })));

    expect(ids("short ui click")).toEqual([]);
    expect(ids("short")).toEqual([]);
    expect(ids("test tone")).toEqual(["plugin/test-tone/default"]);

    const full = PluginIndexBuilder.build([TONE_SCAN]);

    index.replace(full.plugins, full.presets.map((preset) => ({ ...preset, descriptors: preset.loadKey === "quiet" ? silence : DESCRIPTORS })));

    expect(ids("tone")).toEqual(["plugin/test-tone/loud", "plugin/test-tone/quiet"]);
    expect(ids("long")).toEqual(["plugin/test-tone/loud"]);
  });
});

describe("PluginPresetSearch", () => {
  it("matches words and role, and lets measurements confirm words about the sound", () => {
    const index = new PluginIndex();
    const built = PluginIndexBuilder.build([TONE_SCAN]);

    index.replace(built.plugins, built.presets.map((preset) => (preset.loadKey === "quiet" ? { ...preset, descriptors: DESCRIPTORS } : preset)));

    expect(PluginPresetSearch.search(index, { text: "soft pad", role: null, limit: 8 }).map((preset) => preset.id)).toEqual(["plugin/test-tone/quiet"]);
    expect(PluginPresetSearch.search(index, { text: "", role: "lead", limit: 8 }).map((preset) => preset.id)).toEqual(["plugin/test-tone/loud"]);
    expect(PluginPresetSearch.search(index, { text: "dark slow", role: null, limit: 8 }).map((preset) => preset.id)).toEqual(["plugin/test-tone/quiet"]);

    index.replace(built.plugins.map((plugin) => ({ ...plugin, status: "crashed" })), built.presets);

    expect(PluginPresetSearch.search(index, { text: "pad", role: null, limit: 8 })).toEqual([]);
  });

  it("offers the plugin a request names first, ranked by the rest of its words; a short common name names nothing", () => {
    const tone = TONE_SCAN.plugins[0]!;

    const rival = {
      path: "/clap/jx303.clap",
      plugins: [{ ...tone, id: "test.jx303", name: "JX303 v1.2" }, { ...tone, id: "test.wider", name: "Wider", kind: "effect" as const }],
      presets: [
        { ...TONE_SCAN.presets[0]!, name: "Acid Pad", file: "/presets/JX/Pads/Acid Pad.jx", key: "acid", pluginIds: ["test.jx303"] },
        { ...TONE_SCAN.presets[0]!, name: "Wide Pad", file: "/presets/Wider/Wide Pad.w", key: "wide", pluginIds: ["test.wider"] },
      ],
    };

    const built = PluginIndexBuilder.build([TONE_SCAN, rival]);
    const index = new PluginIndex();
    const ids = (text: string): string[] => PluginPresetSearch.search(index, { text, role: null, limit: 8 }).map((preset) => preset.id);

    index.replace(built.plugins, built.presets);

    expect(ids("test tone pad")).toEqual(["plugin/test-tone/quiet", "plugin/test-tone/loud", "plugin/jx303-v1-2/acid-pad", "plugin/wider/wide-pad"]);
    expect(ids("jx303")).toEqual(["plugin/jx303-v1-2/acid-pad"]);
    expect(PluginNameMatch.named(built.plugins, "wider pad").ids.size).toBe(0);

    const named = (name: string, text: string): number => PluginNameMatch.named([{ ...built.plugins[0]!, id: name, name }], text).ids.size;

    expect([named("OB-Xf", "ob-xf lead"), named("TyrellN6", "tyrell pad"), named("Pianoteq 8", "piano pad")]).toEqual([1, 1, 0]);
    expect([named("TAL Reverb 4 Plugin", "tal reverb"), named("CHOWTapeModel", "chow tape"), named("ChowCentaur", "centaur overdrive")]).toEqual([1, 1, 1]);
  });
});

describe("drums from plugins", () => {
  it("offers a drums part only kits: a synth's single drum hit would play every lane", () => {
    const hit = (name: string, category: string) => ({ ...TONE_SCAN.presets[0]!, name, key: `hit:${name}`, features: [category] });
    const synth = { ...TONE_SCAN, presets: [hit("Drum Snare", "Drums"), hit("808 Kit", "Drums")] };
    const built = PluginIndexBuilder.build([synth]);
    const index = new PluginIndex();

    index.replace(built.plugins, built.presets);

    expect(PluginPresetSearch.search(index, { text: "", role: "drums", limit: 10 }).map((preset) => preset.name)).toEqual(["808 Kit"]);
    expect(PluginPresetSearch.search(index, { text: "snare", role: null, limit: 10 }).map((preset) => preset.name)).toEqual(["Drum Snare"]);
  });
});
