import { describe, expect, it } from "vitest";

import { SectionBackingStems } from "@/Application/Agents/Models/SectionBackingStems";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMetrics } from "@/Application/Audio/Types/StemMetrics";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

const PLAN = (() => {
  const score = ScoreParser.parse({
    text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form verse:8 chorus:24
chords verse: I
chords chorus: IV
track lead sound=synth/saw-lead role=lead
track pad sound=synth/warm-pad role=pad
lead verse notes "c4:1/1"
pad chorus notes "c4:1/1"
`,
  });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan;
})();

const SECTIONS = [{ label: "verse", start: 0, end: 16 }, { label: "chorus", start: 16, end: 64 }];

function metrics(integratedLufs: number, transientsPerSecond: number): StemMetrics
{
  return { integratedLufs, shortTermMaxLufs: null, peakDb: null, rmsDb: null, crestDb: null, loudnessRangeLu: null, bandsDb: [], centroidHz: null, width: 0, transientsPerSecond };
}

describe("SectionBackingStems", () => {
  it("renders the song with its vocal tracks muted, a section in windows of at most 30 s", () => {
    const items = SectionBackingStems.items(PLAN, new Set(["lead"]), SECTIONS);
    const chorus = items.get("chorus") ?? [];

    expect(items.get("verse")).toHaveLength(1);
    expect(chorus.map((item) => item.windows[0])).toEqual([{ fromFrame: 768_000, toFrame: 2_208_000 }, { fromFrame: 2_208_000, toFrame: 3_072_000 }]);
    expect(chorus[0]?.plan.tracks.map((track) => `${track.id}:${track.mute}`)).toEqual(["lead:true", "pad:false"]);
    expect(new Set([...items.values()].flat().map((item) => item.key)).size).toBe(3);
  });

  it("joins a section's windows by power and counts transients per bar; an unmeasured section is left out", () => {
    const items = SectionBackingStems.items(PLAN, new Set(["lead"]), SECTIONS);
    const chorus = items.get("chorus") ?? [];
    const measured = new Map([[chorus[0]?.key, metrics(-20, 2)], [chorus[1]?.key, metrics(-20, 4)]]);
    const stems: StemMeasurementLookup = { find: (key) => (measured.has(key) ? { metrics: measured.get(key) as StemMetrics, fresh: true } : null), failure: () => null };
    const read = SectionBackingStems.read(items, new Map([["verse", 8], ["chorus", 24]]), stems);

    expect(read.has("verse")).toBe(false);
    expect(read.get("chorus")?.lufs).toBeCloseTo(-20, 5);
    expect(read.get("chorus")?.onsetsPerBar).toBe(5.5);
  });
});
