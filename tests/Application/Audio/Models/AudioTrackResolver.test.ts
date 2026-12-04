import { describe, expect, it } from "vitest";

import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import type { TakeClipTake } from "@/Application/Audio/Interfaces/TakeClipTake";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import type { ClipParams } from "@/Application/Audio/Types/ClipParams";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { PreparedTakeClip } from "@/Application/Ports/Interfaces/MusicAnalysisPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const SHA = "c".repeat(64);

const SCORE = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form verse:4 chorus:8
chords verse: i
chords chorus: VI
take B = f3 "takeB.mp3"
track vox take=B stem=vocals role=lead
vox chorus audio from=9 bars=8 gain=-3
`;

const ANALYSIS = {
  ...SyntheticTake.analysis({
    tempo: 100,
    tonic: 9,
    mode: "minor",
    sections: [
      { bars: 8, chords: ["9:min"], timbre: 1, loudness: -20, lyrics: null },
      { bars: 8, chords: ["5:maj"], timbre: 5, loudness: -12, lyrics: "hold on" },
    ],
  }),
  stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] },
} as unknown as SongAnalysis;

const VOCALS = "a".repeat(64);

function compile(
  clips: ReadonlyMap<string, PreparedTakeClip>,
  failures: ReadonlyMap<string, string> = new Map(),
  stems: Readonly<Record<string, string>> = { vocals: VOCALS },
  clean: TakeClipTake["clean"] = [],
  text: string = SCORE,
): ReturnType<typeof RenderPlanCompiler.compile>
{
  const takes: TakeClipSources = {
    take: (fileId) => (fileId === "f3" ? { sha256: SHA, name: "takeB.mp3", analysis: ANALYSIS, metadata: null, stems, clean } : null),
    prepared: (key) => clips.get(key),
    failure: (key) => failures.get(key),
  };

  const score = ScoreParser.parse({ text });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], takes });
}

function regions(compilation: ReturnType<typeof RenderPlanCompiler.compile>): ClipParams["regions"]
{
  const vox = compilation.plan.tracks.find((track) => track.id === "vox");

  expect(vox?.instrument.kind).toBe("clip");

  return (vox?.instrument.params as ClipParams).regions;
}

describe("audio tracks in the plan", () => {
  it("asks for a reversed clip under its own key, and a forward one as before", () => {
    const forward = compile(new Map()).takes.clips[0];
    const reversed = compile(new Map(), new Map(), { vocals: VOCALS }, [], SCORE.replace("gain=-3", "gain=-3 reverse=on")).takes.clips[0];

    expect(forward?.request).not.toHaveProperty("reverse");
    expect(reversed?.request).toMatchObject({ reverse: true });
    expect(reversed?.key).not.toBe(forward?.key);
  });

  it("plays a clip once it is prepared, from its section's frame, and asks for it until then", () => {
    const pending = compile(new Map());
    const job = pending.takes.clips[0];

    expect(regions(pending)).toEqual([]);
    expect(pending.takes.clips).toHaveLength(1);
    expect(job?.request).toMatchObject({ sha256: SHA, file: "vocals.flac", sourceSha256: VOCALS, semitones: 3, keepFormants: true });
    expect(pending.takes.clean).toHaveLength(1);
    expect(pending.warnings.map((warning) => warning.reason)).toContain("take-preparing");
    expect(pending.plan.dependencies).toEqual([]);

    const prepared = compile(new Map([[job?.key ?? "", { path: "@takes/abc.wav", frames: 16 * 48_000 + 100, elapsedMs: 1 }]]));

    expect(regions(prepared)).toEqual([{ path: "@takes/abc.wav", atFrame: 8 * 48_000, lengthFrames: 16 * 48_000, offsetFrames: 0, gainDb: -3, fadeInFrames: 480, fadeOutFrames: 480 }]);
    expect(prepared.takes.clips).toEqual([]);
    expect(prepared.warnings.map((warning) => warning.reason)).not.toContain("take-preparing");
  });

  it("fades each end on its own and leaves a muted clip unprepared and silent", () => {
    const job = compile(new Map()).takes.clips[0];
    const clips = new Map([[job?.key ?? "", { path: "@takes/abc.wav", frames: 16 * 48_000, elapsedMs: 1 }]]);
    const faded = compile(clips, new Map(), { vocals: VOCALS }, [], SCORE.replace("gain=-3", "gain=-3 fade=20 fadeout=500"));
    const muted = compile(new Map(), new Map(), { vocals: VOCALS }, [], SCORE.replace("gain=-3", "gain=-3 mute=on"));

    expect(regions(faded)).toMatchObject([{ fadeInFrames: 960, fadeOutFrames: 24_000 }]);
    expect(regions(muted)).toEqual([]);
    expect(muted.takes.clips).toEqual([]);
  });

  it("keeps playing the fast vocal while the clean vocal that arrived is prepared", () => {
    const fastKey = compile(new Map()).takes.clips[0]?.key ?? "";
    const fast = { path: "@takes/fast.wav", frames: 16 * 48_000, elapsedMs: 1 };
    const clean = [{ start: 0, end: 600, sha256: "d".repeat(64), model: "vocal-separation/mel-roformer@1" }];
    const swapping = compile(new Map([[fastKey, fast]]), new Map(), { vocals: VOCALS }, clean);
    const cleanJob = swapping.takes.clips[0];

    expect(cleanJob?.request.sourceSha256).toBe("d".repeat(64));
    expect(regions(swapping).map((region) => region.path)).toEqual(["@takes/fast.wav"]);

    const swapped = compile(new Map([[fastKey, fast], [cleanJob?.key ?? "", { path: "@takes/clean.wav", frames: 16 * 48_000, elapsedMs: 1 }]]), new Map(), { vocals: VOCALS }, clean);

    expect(regions(swapped).map((region) => region.path)).toEqual(["@takes/clean.wav"]);
  });

  it("plays the take's own file as it is before the take is analyzed", () => {
    const score = ScoreParser.parse({ text: SCORE.replace("stem=vocals", "stem=original").replace("audio from=9 bars=8 gain=-3", "audio warp=off offset=1.5") });

    const takes: TakeClipSources = {
      take: () => ({ sha256: SHA, name: "takeB.mp3", analysis: null, metadata: null, stems: {}, clean: [] }),
      prepared: () => undefined,
      failure: () => undefined,
    };

    const pending = RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], takes });

    expect(pending.takes.analyses).toEqual([SHA]);
    expect(pending.warnings.some((warning) => warning.message.includes("not analyzed"))).toBe(false);
    expect(pending.takes.clips[0]?.request).toMatchObject({ sha256: SHA, file: "original", sourceSha256: SHA, sourceBeats: [1.5, 17.5], targetBeats: [0, 16], semitones: 0 });

    const prepared = RenderPlanCompiler.compile({
      score,
      performed: ExpansionEngine.expand(score),
      dependencies: [],
      takes: { ...takes, prepared: () => ({ path: "@takes/own.wav", frames: 5 * 48_000, elapsedMs: 1 }) },
    });

    expect(regions(prepared)).toMatchObject([{ path: "@takes/own.wav", atFrame: 8 * 48_000, lengthFrames: 5 * 48_000 }]);
  });

  it("leaves a clip whose stem is not on this computer silent and says so", () => {
    const missing = compile(new Map(), new Map(), {});

    expect(regions(missing)).toEqual([]);
    expect(missing.takes.clips).toEqual([]);
    expect(missing.warnings.find((warning) => warning.reason === "take-missing")?.message).toContain("the take's vocals is not on this computer");
  });

  it("leaves out a clip that could not be prepared and says why", () => {
    const key = compile(new Map()).takes.clips[0]?.key ?? "";
    const failed = compile(new Map(), new Map([[key, "the take's vocals.flac is not on this computer"]]));

    expect(regions(failed)).toEqual([]);
    expect(failed.takes.clips).toEqual([]);
    expect(failed.warnings.find((warning) => warning.reason === "take-refused")?.message).toContain("could not be prepared (the take's vocals.flac is not on this computer)");
  });
});
