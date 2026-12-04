import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const BASS = new ContentCatalog([contentPackFixture({
  id: "range-pack",
  instruments: [{ id: "range-pack/bass", name: "Bass", path: "bass.sfz", roles: ["bass"], tags: ["bass"], description: "Bass.", gainDb: 0, playableRange: [28, 55] }],
})]);

describe("PlayableRangeResolver", () => {
  it("moves notes outside the recorded range by octaves into it and says so once per track", () => {
    const score = ScoreParser.parse({
      text: ["song tempo=120 key=C:major meter=4/4 seed=1 gen=1 feel=off", "form A:1", "track b sound=sfz/range-pack/bass role=bass", `b A notes "C1:1/4 C3:1/4 C5:1/4"`].join("\n"),
    });

    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), content: BASS, dependencies: [] });
    const pitches = compiled.plan.events.flatMap((event) => (event.kind.kind === "noteOn" ? [event.kind.pitch] : []));

    expect(pitches).toEqual([36, 48, 48]);
    expect(compiled.warnings.filter((warning) => warning.kind === "range")).toHaveLength(1);
    expect(compiled.warnings[0]?.message).toContain("2 note(s)");
  });

  it("keeps an SFZ instrument a plugin sound plays inside the keys it has samples for", () => {
    const score = ScoreParser.parse({
      text: [
        "song tempo=120 key=C:major meter=4/4 seed=1 gen=1 feel=off",
        "form A:1",
        "plugin sfizz = vst3.E8FAB71815ED46E38B5983101E12993F",
        "track v sound=plugin/sfizz/violins role=pad",
        `v A notes "C3:1/4 G3:1/4 C8:1/4"`,
      ].join("\n"),
    });

    const violins = {
      slug: "sfizz",
      name: "violins",
      pluginId: "vst3.E8FAB71815ED46E38B5983101E12993F",
      pluginVersion: "1.2.3",
      origin: null,
      params: {},
      stateSha256: null,
      description: "",
      articulations: null,
      playableRange: [55, 96] as const,
    };

    const compiled = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], plugins: { installed: new Map(), sounds: [violins], frozen: [], locks: [] } });
    const pitches = compiled.plan.events.flatMap((event) => (event.kind.kind === "noteOn" ? [event.kind.pitch] : []));

    expect(pitches).toEqual([60, 55, 96]);
    expect(compiled.warnings.find((warning) => warning.kind === "range")?.message).toContain("2 note(s)");
  });

  it("fits a generated voicing into the range without a warning", () => {
    const score = ScoreParser.parse({
      text: ["song tempo=120 key=C:major meter=4/4 seed=1 gen=1 feel=off", "form A:1", "chords A: I", "track b sound=sfz/range-pack/bass role=bass", `b A chord oct=5 "1"`].join("\n"),
    });

    const performed = ExpansionEngine.expand(score);

    const compiled = RenderPlanCompiler.compile({ score, performed, content: BASS, dependencies: [] });
    const pitches = compiled.plan.events.flatMap((event) => (event.kind.kind === "noteOn" ? [event.kind.pitch] : []));

    expect(performed.events.some((event) => event.kind === "note" && event.midi > 55)).toBe(true);
    expect(pitches.length).toBeGreaterThan(0);
    expect(pitches.every((pitch) => pitch >= 28 && pitch <= 55)).toBe(true);
    expect(compiled.warnings.filter((warning) => warning.kind === "range")).toEqual([]);
  });
});
