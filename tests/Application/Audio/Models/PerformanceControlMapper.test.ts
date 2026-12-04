import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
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

function controllers(tracks: readonly string[], clips: readonly string[]): Map<string, Set<number>>
{
  const score = ScoreParser.parse({ text: ["song tempo=100 key=C:major meter=4/4 seed=1 gen=1 feel=off", "form A:2", "chords A: I | IV", ...tracks, ...clips].join("\n") });
  const plan = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: STRINGS, dependencies: [] }).plan;
  const used = new Map<string, Set<number>>();

  for (const event of plan.events) {
    if (event.kind.kind === "control") {
      used.set(event.kind.track, (used.get(event.kind.track) ?? new Set()).add(event.kind.controller));
    }
  }

  return used;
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
});
