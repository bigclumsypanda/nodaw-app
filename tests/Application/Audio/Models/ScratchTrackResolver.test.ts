import { describe, expect, it } from "vitest";

import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { VinylParams } from "@/Application/Audio/Types/VinylParams";
import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { MacroActivity } from "@/Domain/Music/Expansion/Models/MacroActivity";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";

const content = new ContentCatalog([contentPackFixture({
  id: "sfx-impacts",
  name: "SFX Library: Impacts",
  license: { id: "CC0-1.0", author: "Someone", source: "https://example.org" },
  instruments: [{
    id: "sfx-impacts/impact-ahh",
    name: "Ahh",
    path: "impact-ahh.sfz",
    roles: ["fx"],
    tags: ["vocal"],
    description: "A sung ahh.",
    gainDb: -2,
    portable: true,
    sample: "samples/ahh.wav",
    category: "impact",
  }],
})]);

const SONG = "song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack scr role=fx\n";

function compile(clips: string, samples: ReadonlySet<string> = new Set())
{
  const score = ScoreParser.parse({ text: `${SONG}${clips}` });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], content, projectSamples: samples });
}

describe("ScratchTrackResolver", () => {
  it("puts each gesture of a scratch clip on the deck: a cue on the clip's recording, its speed and fader at its step", () => {
    const compiled = compile('scr A scratch "baby . . backspin" sample=sfx/lib/impact/ahh from=0.5 gain=-6\n');
    const track = compiled.plan.tracks.find((candidate) => candidate.id === "scr");
    const deck = track?.instrument.params as VinylParams;

    expect(track?.instrument.kind).toBe("vinyl");
    expect(deck.sources).toEqual(["sfx-impacts/samples/ahh.wav"]);
    expect(compiled.plan.dependencies.map((dependency) => dependency.id)).toEqual(["sfx-impacts"]);
    expect(deck.cues[0]).toEqual({ frame: 0, source: 0, position: 24_000 });
    expect(deck.cues[1]?.frame).toBe(72_000);
    expect(deck.cues[1]?.position).toBeGreaterThan(24_000);
    expect(Math.max(...deck.fader.map((point) => point.value))).toBeCloseTo(Math.pow(10, -8 / 20), 6);
    expect(deck.fader.at(-1)?.value).toBe(0);
    expect(deck.motion.every((point, index) => index === 0 || point.frame >= (deck.motion[index - 1]?.frame ?? 0))).toBe(true);
  });

  it("plays a generated project sample and reports a recording it cannot play", () => {
    const generated = compile('scr A scratch "chirp" sample=asset:gen-yeah-1.wav\n', new Set(["gen-yeah-1.wav"]));
    const missing = compile('scr A scratch "chirp" sample=sfx/lib/impact/nope\n');

    expect((generated.plan.tracks[0]?.instrument.params as VinylParams).sources).toEqual(["@project/samples/gen-yeah-1.wav"]);
    expect((missing.plan.tracks[0]?.instrument.params as VinylParams).cues).toEqual([]);
    expect(missing.warnings.map((warning) => warning.message)).toContain("track `scr`: `sfx/lib/impact/nope` is not an installed sound (find_sounds lists them); its gestures are silent.");
  });

  it("plays any other sound into a record: the clip's notes, or the key's root, rendered when the deck is built", () => {
    const compiled = compile('scr A scratch "baby" sample=synth/warm-pad notes=c4+eb4+g4\n');
    const deck = compiled.plan.tracks[0]?.instrument.params as VinylParams;
    const record = deck.sources[0];

    expect(typeof record === "object" && record.pitches).toEqual([60, 63, 67]);
    expect(typeof record === "object" && [record.instrument.kind, record.heldFrames, record.frames]).toEqual(["synth", 28_800, 76_800]);
    expect(compile('scr A scratch "baby" sample=synth/warm-pad\n').plan.tracks[0]?.instrument.params).toMatchObject({ sources: [{ pitches: [60] }] });
    expect(compile('scr A scratch "baby" sample=plugin/surge/pad\n').warnings.map((warning) => warning.message)[0]).toContain("is a plugin sound");
  });

  it("plays the track's own chain after the deck, moved by its macros, but never the sound's default chain", () => {
    const deck = 'scr A scratch "baby . chirp backspin" sample=synth/warm-pad\nmacro scr.drive = sound.drive range=0..1 default=1\nmacro scr.cut = sound.cutoff range=0..1 default=0.5\n';

    const tube = (chain: string): unknown => {
      const score = ScoreParser.parse({ text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack scr sound=synth/warm-pad role=fx${chain}\n${deck}` });
      const inserts = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], content }).plan.tracks[0]?.inserts ?? [];

      return {
        tube: inserts.map((insert) => insert.params as { algorithm?: string; values?: { tube?: number } }).find((params) => params.algorithm === "Tube2")?.values?.tube ?? null,
        inactive: MacroActivity.inactive(score),
      };
    };

    expect(tube(" chain=pad-lush")).toEqual({ tube: 0.55, inactive: ["scr.cut"] });
    expect(tube("")).toEqual({ tube: null, inactive: ["scr.drive", "scr.cut"] });
  });
});
