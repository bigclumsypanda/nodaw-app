import { describe, expect, it } from "vitest";

import type { PluginCompileSources } from "@/Application/Audio/Interfaces/PluginCompileSources";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { ClapPluginParams } from "@/Application/Audio/Types/ClapPluginParams";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
import { PLUGIN_SCORE, pluginSources, TONE_PLUGIN } from "@test/PluginFixtures";

function compile(plugins: PluginCompileSources, text = PLUGIN_SCORE)
{
  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], plugins });
}

const LOCK = { id: TONE_PLUGIN.id, version: "1.0.0", vendor: "NoDAW tests", name: "Test Tone", format: "clap" as const };

describe("PluginTrackResolver", () => {
  it("plays an installed plugin sound by its state, parameters and macros", () => {
    const compiled = compile(pluginSources());
    const lead = compiled.plan.tracks.find((track) => track.id === "lead");
    const params = lead?.instrument.params as ClapPluginParams;

    expect(lead?.instrument.kind).toBe("clap");
    expect(params).toMatchObject({ pluginId: TONE_PLUGIN.id, file: TONE_PLUGIN.file, stateRef: "a".repeat(64), node: "track:lead" });
    expect(params.params).toEqual({ "1": 0.6 });
    expect(params.preset).toBeUndefined();
    expect(compiled.plugins.locks).toEqual([LOCK]);
    expect(compiled.warnings).toEqual([]);
  });

  it("pins the role default's pack only when it stands in for a missing plugin", () => {
    const text = PLUGIN_SCORE.replace("role=lead", "role=keys");
    const score = ScoreParser.parse({ text });
    const content = new ContentCatalog([contentPackFixture()]);
    const compileWith = (plugins: PluginCompileSources) => RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], plugins, content });

    expect(compileWith(pluginSources()).plan.dependencies).toEqual([]);
    expect(compileWith(pluginSources({ installed: new Map(), locks: [LOCK] })).plan.dependencies.map((dependency) => dependency.id)).toEqual(["salamander"]);
  });

  it("plays the role default with a warning naming a missing plugin, notes kept", () => {
    const compiled = compile(pluginSources({ installed: new Map(), locks: [LOCK] }));
    const lead = compiled.plan.tracks.find((track) => track.id === "lead");

    expect(lead?.instrument.kind).not.toBe("clap");
    expect(compiled.plan.events.some((event) => event.kind.kind === "noteOn" && event.kind.track === "lead")).toBe(true);
    expect(compiled.warnings[0]).toMatchObject({ reason: "missing-plugin", track: "lead" });
    expect(compiled.warnings[0]?.message).toContain("Test Tone by NoDAW tests");
    expect(compiled.plugins.locks).toEqual([LOCK]);
  });

  it("plays a matching frozen stem for a missing plugin, never a stale one", () => {
    const fingerprint = compile(pluginSources()).plugins.fingerprints.get("lead") ?? "";
    const frozen = [{ track: "lead", hash: "f".repeat(64), fingerprint, frames: 96_000 }];
    const missing = { installed: new Map(), frozen };
    const played = compile(pluginSources(missing));
    const stale = compile(pluginSources(missing), PLUGIN_SCORE.replace("default=0.6", "default=0.7"));

    expect(played.plan.tracks.find((track) => track.id === "lead")?.instrument).toEqual({ kind: "stem", gainDb: 0, params: { path: `@frozen/${"f".repeat(64)}.wav` } });
    expect(played.warnings[0]?.message).toContain("frozen stem");
    expect(stale.plan.tracks.find((track) => track.id === "lead")?.instrument.kind).not.toBe("stem");
    expect(stale.warnings[0]?.message).toContain("no longer matches");
  });

  it("loads the origin preset only when the plugin keeps no state", () => {
    const sound = { ...pluginSources().sounds[0]!, stateSha256: null };
    const params = compile(pluginSources({ sounds: [sound] })).plan.tracks[0]?.instrument.params as ClapPluginParams;

    expect(params.stateRef).toBeUndefined();
    expect(params.preset).toEqual({ key: "loud" });
  });

  it("plays another installed version and says the sound may differ", () => {
    const compiled = compile(pluginSources({ locks: [{ ...LOCK, version: "0.9.0" }] }));

    expect(compiled.plan.tracks[0]?.instrument.kind).toBe("clap");
    expect(compiled.warnings).toMatchObject([{ kind: "plugin", reason: "plugin-version", requested: "0.9.0", resolved: "1.0.0" }]);
    expect(compiled.plugins.locks).toEqual([LOCK]);
  });

  it("plays a plugin effect as the track's chain with its macros, and dry without the plugin", () => {
    const text = [
      "song tempo=120 key=C:ionian meter=4/4 swing=0 seed=1 gen=1",
      "form A:1",
      "plugin tone = org.nodaw.test.tone",
      "track lead sound=synth/warm-pad role=lead chain=plugin/tone/warm",
      'lead A notes "c4:1/2"',
      "macro lead.wet = chain.param:1 range=0..1 default=0.3",
      "",
    ].join("\n");

    const played = compile(pluginSources(), text);
    const insert = played.plan.tracks[0]?.inserts.find((entry) => entry.kind === "clapFx");

    expect(played.plan.tracks[0]?.instrument.kind).not.toBe("clap");
    expect(insert?.params).toMatchObject({ pluginId: TONE_PLUGIN.id, params: { "1": 0.3 }, node: "track:lead/insert:chain" });
    expect(played.plugins.locks).toEqual([LOCK]);

    const dry = compile(pluginSources({ installed: new Map() }), text);

    expect(dry.plan.tracks[0]?.inserts.some((entry) => entry.kind === "clapFx")).toBe(false);
    expect(dry.warnings[0]).toMatchObject({ reason: "missing-plugin", track: "lead" });
  });

  it("plays plugin slots on the mix buses and the master on their own nodes, and keeps their locks when missing", () => {
    const text = [
      "song tempo=120 key=C:ionian meter=4/4 swing=0 seed=1 gen=1",
      "form A:1",
      "plugin tone = org.nodaw.test.tone",
      "track lead sound=synth/warm-pad role=lead",
      'lead A notes "c4:1/2"',
      "fx bus:drums = comp thr=-14 | plugin tone/warm",
      "fx bus:room = plugin tone/warm",
      "fx master = plugin tone/warm",
      "",
    ].join("\n");

    const played = compile(pluginSources(), text);

    const nodes = (inserts: readonly { readonly kind: string; readonly params: unknown }[] | undefined): unknown[] =>
      (inserts ?? []).filter((entry) => entry.kind === "clapFx").map((entry) => (entry.params as ClapPluginParams).node);

    expect(nodes(played.plan.buses.find((bus) => bus.id === "drums")?.inserts)).toEqual(["bus:drums/insert:fx1"]);
    expect(nodes(played.plan.master.inserts)).toEqual(["master/insert:fx0"]);
    expect(played.plugins.locks).toEqual([LOCK]);

    const dry = compile(pluginSources({ installed: new Map(), locks: [LOCK] }), text);

    expect(nodes(dry.plan.master.inserts)).toEqual([]);
    expect(dry.warnings.map((warning) => warning.message)).toContain(`\`fx master\`: plugin effect ${TONE_PLUGIN.id} is not installed; the chain plays without it.`);
    expect(dry.plugins.locks).toEqual([LOCK]);
  });

  it("plays a slot's macro on the plugin's own parameter and automates it by its id", () => {
    const text = [
      "song tempo=120 key=C:ionian meter=4/4 swing=0 seed=1 gen=1",
      "form A:2",
      "plugin tone = org.nodaw.test.tone",
      "track lead sound=synth/warm-pad role=lead",
      'lead A notes "c4:1/2"',
      "fx lead = comp thr=-14 | plugin tone/warm",
      "macro lead.air = fx.tone.param:1 range=0..0.5 default=0.9",
      "auto lead.fx.tone.param:1 A 0.2 -> 0.4",
      "",
    ].join("\n");

    const score = ScoreParser.parse({ text });

    expect(score.diagnostics).toEqual([]);

    const played = compile(pluginSources(), text);
    const lead = played.plan.tracks.find((track) => track.id === "lead");
    const slot = lead?.inserts.findIndex((entry) => entry.kind === "clapFx") ?? -1;

    expect((lead?.inserts[slot]?.params as ClapPluginParams).params).toEqual({ "1": 0.5 });
    expect(played.plan.automation.find((lane) => lane.track === "lead")?.target).toEqual({ insert: { slot, param: { pluginParam: { id: 1 } } } });
  });
});
