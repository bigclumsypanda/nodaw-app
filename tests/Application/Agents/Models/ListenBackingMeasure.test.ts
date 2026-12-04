import { describe, expect, it } from "vitest";

import { ListenBackingMeasure } from "@/Application/Agents/Models/ListenBackingMeasure";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { StemMeasurementStore } from "@/Application/Audio/Models/StemMeasurementStore";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const ANALYSIS = {
  ...SyntheticTake.analysis({ tempo: 120, tonic: 0, mode: "major", sections: [{ bars: 8, chords: ["0:maj"], timbre: 1, loudness: -14, lyrics: "la la" }] }),
  stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] },
} as unknown as SongAnalysis;

const TAKES: TakeClipSources = {
  take: (fileId) => (fileId === "f3" ? { sha256: "c".repeat(64), name: "take.mp3", analysis: ANALYSIS, metadata: null, stems: { vocals: "a".repeat(64) }, clean: [] } : null),
  prepared: () => undefined,
  failure: () => undefined,
};

describe("ListenBackingMeasure", () => {
  it("stops waiting for the backing renders as soon as the listen is canceled", async () => {
    const score = ScoreParser.parse({
      text: `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form verse:8
chords verse: I
take B = f3 "take.mp3"
track vox take=B stem=vocals role=lead
track pad sound=synth/warm-pad role=pad
vox verse audio from=1 bars=8
pad verse notes "c4:1/1"
`,
    });

    const performed = ExpansionEngine.expand(score);
    const plan = RenderPlanCompiler.compile({ score, performed, dependencies: [], takes: TAKES }).plan;
    let asked = 0;

    const measure = (): Promise<boolean> => {
      asked += 1;

      return new Promise<boolean>(() => undefined);
    };

    const stems = { measure, find: () => null, failure: () => null } as unknown as StemMeasurementStore;
    const controller = new AbortController();
    const measuring = ListenBackingMeasure.measure({ score, performed, plan, framesAt: TempoMapBuilder.build(score, performed).framesAt, takes: TAKES, stems, signal: controller.signal });

    controller.abort(new Error("stopped"));

    await expect(measuring).resolves.toBeNull();
    expect(asked).toBe(1);

    await expect(ListenBackingMeasure.measure({ score, performed, plan, framesAt: TempoMapBuilder.build(score, performed).framesAt, takes: TAKES, stems, signal: controller.signal })).resolves
      .toBeNull();

    expect(asked).toBe(1);
  });
});
