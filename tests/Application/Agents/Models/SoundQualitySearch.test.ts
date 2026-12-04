import { describe, expect, it } from "vitest";

import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { EvalPluginServices } from "@test/Bench/EvalPluginServices";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { MANY_PADS_SCAN, PIANOTEQ_SCAN, PRO_EQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN } from "@test/QualityPluginScans";

interface FoundSound
{
  readonly id: string;
  readonly tier: string;
  readonly rated?: string;
}

function fixture(reports: readonly PluginScanReport[])
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const plugins: PluginToolServices = EvalPluginServices.fromReports(reports);
  const content = new ContentCatalog([contentPackFixture()]);

  files.setPluginProvider(() => plugins.catalog.installed());
  files.createProject("Quality order");

  const tools = AgentToolSetFactory.create({ projectFiles: files, content: () => content, plugins });

  const search = async (input: Record<string, unknown>): Promise<{ readonly summary: string; readonly sounds: FoundSound[] }> => {
    const outcome = await tools.find((tool) => tool.name === "find_sounds")!.handle(input, { contextKey: "test", isCurrent: () => true });

    return outcome.ok ? { summary: outcome.summary ?? "", sounds: (outcome.data as { sounds: FoundSound[] }).sounds } : { summary: "", sounds: [] };
  };

  const find = async (input: Record<string, unknown>): Promise<FoundSound[]> => (await search(input)).sounds;

  return { files, plugins, find, search };
}

describe("find_sounds in quality order", () => {
  it("takes a piano plugin for a piano before the recording, and never a synth's piano before the recording", async () => {
    const withPianoteq = await fixture([PIANOTEQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN]).find({ query: "piano ballad", limit: 6 });
    const without = await fixture([SURGE_SCAN, TOY_SYNTH_SCAN]).find({ query: "piano ballad", limit: 6 });
    const ids = without.map((sound) => sound.id);

    expect(withPianoteq[0]).toMatchObject({ tier: "plugin" });
    expect(withPianoteq[0]).not.toHaveProperty("rated");
    expect(withPianoteq[0]?.id).toMatch(/^plugin\/pianoteq-8-stage\//u);
    expect(without[0]).toEqual(expect.objectContaining({ id: "sfz/salamander/grand", tier: "recording" }));
    expect(ids.indexOf("plugin/surge-xt/piano-bell")).toBeGreaterThan(0);
    expect(ids.indexOf("plugin/toy-synth/grand-piano")).toBeGreaterThan(0);
    expect(ids.findIndex((id) => id.startsWith("synth/"))).not.toBe(0);
  });

  it("keeps a role-less piano plugin for a keys search, and never lets synths or effects outrank the recording (review round 1)", async () => {
    const withPianoteq = fixture([PIANOTEQ_SCAN, SURGE_SCAN, PRO_EQ_SCAN]);
    const without = fixture([SURGE_SCAN, PRO_EQ_SCAN]);

    expect((await withPianoteq.find({ query: "piano", role: "keys" }))[0]?.id).toMatch(/^plugin\/pianoteq-8-stage\//u);
    expect((await withPianoteq.find({ query: "piano keys" }))[0]?.id).toMatch(/^plugin\/pianoteq-8-stage\//u);
    expect((await without.find({ role: "keys", limit: 3 }))[0]?.id).toBe("sfz/salamander/grand");
    expect((await without.find({ query: "bright", source: "plugin" })).find((sound) => sound.id.startsWith("plugin/pro-q-3/"))?.tier).toBe("effect");

    const analog = (await without.find({ query: "warm analog", limit: 24 })).map((sound) => sound.id);

    expect(analog.indexOf("synth/warm-pad")).toBeLessThan(analog.indexOf("plugin/pro-q-3/warm-vocal"));
  });

  it("takes a synth plugin's preset for an electronic part before the built-in synth", async () => {
    const sounds = await fixture([SURGE_SCAN, TOY_SYNTH_SCAN]).find({ query: "synthwave saw lead", limit: 6 });
    const ids = sounds.map((sound) => sound.id);

    expect(sounds[0]).toEqual({ ...sounds[0], id: "plugin/surge-xt/bright-saw-lead", tier: "plugin" });
    expect(ids.indexOf("plugin/toy-synth/saw-lead")).toBeLessThan(ids.indexOf("synth/saw-lead"));
  });

  it("puts a prepared sound that fits before everything, and follows the user's mark", async () => {
    const { files, plugins, find } = fixture([PIANOTEQ_SCAN, SURGE_SCAN]);
    const project = files.current()!;

    files.update(
      {
        ...project,
        pluginSounds: [{
          pluginId: "org.surge-synth-team.surge-xt",
          pluginVersion: "1.0.0",
          slug: "surge-xt",
          name: "felt",
          description: "soft felt piano for ballads",
          stateSha256: null,
          params: {},
          origin: null,
          articulations: null,
        }],
      },
      "seed",
      "plugins",
    );

    expect((await find({ query: "piano ballad" }))[0]).toMatchObject({ id: "plugin/surge-xt/felt", tier: "prepared" });
    expect((await find({ query: "piano", role: "keys" }))[0]).toMatchObject({ id: "plugin/surge-xt/felt", tier: "prepared" });

    plugins.index.setQualityOverrides({ "org.surge-synth-team.surge-xt": { quality: "basic" } });

    const leads = (await find({ query: "synthwave saw lead", limit: 24 })).map((sound) => sound.id);

    expect(leads.indexOf("synth/saw-lead")).toBeLessThan(leads.indexOf("plugin/surge-xt/bright-saw-lead"));
  });

  it("puts the user's professional plugins first and leaves a plugin out of a kind the user turned off, unless it is named", async () => {
    const { plugins, find } = fixture([PIANOTEQ_SCAN, SURGE_SCAN, TOY_SYNTH_SCAN]);

    plugins.index.setQualityOverrides({ "com.modartt.pianoteq8": { disabledKinds: ["piano"] }, "com.example.toy-synth": { quality: "pro" } });

    expect((await find({ query: "piano ballad", limit: 8 })).some((sound) => sound.id.startsWith("plugin/pianoteq-8-stage/"))).toBe(false);
    expect((await find({ query: "pianoteq ballad" }))[0]?.id).toMatch(/^plugin\/pianoteq-8-stage\//u);
    expect((await find({ query: "synthwave saw lead", limit: 6 }))[0]).toMatchObject({ id: "plugin/toy-synth/saw-lead", tier: "plugin", rated: "pro" });
  });

  it("returns 16 compact, varied candidates with a count per tier and a working next page", async () => {
    const { search, plugins } = fixture([MANY_PADS_SCAN, TOY_SYNTH_SCAN]);
    const descriptors = { lufs: -18, centroidHz: 900, attackMs: 300, sustainDb: -2, width: 0.6, noisiness: 0.05, crestDb: 10 };

    for (const preset of plugins.index.allPresets().filter((entry) => entry.name.startsWith("Init Pad"))) {
      await plugins.index.measured(preset.id, descriptors, null);
    }

    const first = await search({ query: "pad" });
    const second = await search({ query: "pad", page: 2 });
    const third = await search({ query: "pad", page: 3 });
    const firstIds = first.sounds.map((sound) => sound.id);
    const tiers = new Set(first.sounds.map((sound) => sound.tier));
    const size = first.sounds.reduce((sum, sound) => sum + JSON.stringify(sound).length, 0) / first.sounds.length;

    expect(first.sounds).toHaveLength(16);
    expect(tiers.size).toBeGreaterThan(1);
    expect([...first.sounds, ...second.sounds, ...third.sounds].filter((sound) => /^plugin\/surge-xt\/init-pad-\d+$/u.test(sound.id))).toHaveLength(1);
    expect(first.summary).toMatch(/^\d+ matches \(\d+ plugin, .*\d+ synth.*\); 5 near-duplicates folded; showing 1–16, page 1 of \d+: more with page=2\.$/u);
    expect(second.summary).toContain("showing 17–");
    expect(second.sounds.filter((sound) => firstIds.includes(sound.id))).toEqual([]);
    expect(size).toBeLessThanOrEqual(160);
    expect((await search({ query: "pad", page: 9 })).summary).toContain("nothing on page 9 of 3");
    expect(await search({ track: "pad", page: 2 })).toEqual({ summary: "", sounds: [] });
  });
});
