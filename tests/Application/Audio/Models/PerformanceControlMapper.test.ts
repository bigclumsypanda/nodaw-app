import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const STRINGS = new ContentCatalog([contentPackFixture({
  id: "dyn-pack",
  instruments: [{
    id: "dyn-pack/strings",
    name: "Strings",
    path: "strings.sfz",
    roles: ["pad", "lead"],
    tags: ["strings"],
    description: "Strings.",
    gainDb: 0,
    articulations: { sustain: { path: "strings.sfz", gainDb: 0 } },
    defaultArticulation: "sustain",
    dynamicsCc: 1,
  }, {
    id: "dyn-pack/sax",
    name: "Sax",
    path: "sax.sfz",
    roles: ["lead"],
    tags: ["saxophone"],
    description: "Sax.",
    gainDb: 0,
    vibratoCc: 111,
  }],
})]);

type PlannedControl = { readonly controller: number; readonly value: number };

function controls(tracks: readonly string[], clips: readonly string[], pluginSounds: readonly ProjectPluginSound[] = []): Map<string, PlannedControl[]>
{
  const score = ScoreParser.parse({ text: ["song tempo=100 key=C:major meter=4/4 seed=1 gen=1 feel=off", "form A:2", "chords A: I | IV", ...tracks, ...clips].join("\n") });
  const plugins = { installed: new Map(), sounds: pluginSounds, frozen: [], locks: [] };
  const plan = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: STRINGS, dependencies: [], plugins }).plan;
  const used = new Map<string, PlannedControl[]>();

  for (const event of plan.events) {
    if (event.kind.kind === "control") {
      used.set(event.kind.track, [...(used.get(event.kind.track) ?? []), { controller: event.kind.controller, value: event.kind.value }]);
    }
  }

  return used;
}

function controllers(tracks: readonly string[], clips: readonly string[]): Map<string, Set<number>>
{
  return new Map([...controls(tracks, clips)].map(([track, events]) => [track, new Set(events.map((event) => event.controller))]));
}

describe("PerformanceControlMapper", () => {
  it("pedals only instruments with a sustain pedal and sends expression to a recording's dynamics controller", () => {
    const used = controllers([
      "track keys sound=synth/e-piano role=keys",
      "track pad sound=synth/string-ensemble role=pad",
      "track lead sound=sfz/dyn-pack/strings role=lead",
      "track bell sound=fm/glass-bell role=lead",
      "track sax sound=sfz/dyn-pack/sax role=lead",
    ], [`keys A chord "1 . 1 ."`, `pad A chord "1 - - -"`, `lead A melody "1 - - - | 3 - - -"`, `bell A melody "1 - - - | 3 - - -"`, `sax A melody "1 - - - | 3 - - -"`]);

    expect(used.get("keys")).toEqual(new Set([64]));
    expect(used.get("bell")).toBeUndefined();
    expect(used.get("pad")).toEqual(new Set([11]));
    expect(used.get("lead")).toEqual(new Set([1]));
    expect(used.get("sax")).toEqual(new Set([11, 111]));
  });

  it("keeps expression and vibrato for a plugin sound whatever its role's fallback preset", () => {
    const used = controllers(["plugin horn = vst3:0123456789ABCDEF0123456789ABCDEF", "track horn sound=plugin/horn/default role=arp"], [`horn A melody expression=on vibrato=1 "1 - - - | 3 - - -"`]);

    expect(used.get("horn")).toEqual(new Set([1, 11]));
  });

  it("sends a plugin sound's expression on its own controller, as 14-bit pairs when asked", () => {
    const tracks = ["plugin horn = vst3:0123456789ABCDEF0123456789ABCDEF", "track horn sound=plugin/horn/breath role=lead", "track tuba sound=plugin/horn/fine role=lead"];
    const clips = [`horn A melody expression=on vibrato=0 "1 - - - | 3 - - -"`, `tuba A melody expression=on vibrato=0 "1 - - - | 3 - - -"`];
    const sound = { slug: "horn", pluginId: "vst3:0123456789ABCDEF0123456789ABCDEF", pluginVersion: "", origin: null, params: {}, stateSha256: null, description: "", articulations: null };
    const used = controls(tracks, clips, [{ ...sound, name: "breath", expression: { cc: 2, fine: false } }, { ...sound, name: "fine", expression: { cc: 11, fine: true } }]);
    const tuba = used.get("tuba") ?? [];
    const coarse = tuba.filter((event) => event.controller === 11);
    const fine = tuba.filter((event) => event.controller === 43);

    expect(new Set(used.get("horn")?.map((event) => event.controller))).toEqual(new Set([2]));
    expect(new Set(tuba.map((event) => event.controller))).toEqual(new Set([11, 43]));
    expect(fine).toHaveLength(coarse.length);
    expect(tuba[0]?.controller).toBe(11);
    expect(fine.some((event) => event.value !== 0 && event.value !== 127)).toBe(true);
  });
});
