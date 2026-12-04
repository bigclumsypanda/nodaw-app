import { describe, expect, it } from "vitest";

import { PREMASTER_STEM } from "@/Application/Audio/Config/AutoMasterConfig";
import type { NoteActivity } from "@/Application/Audio/Interfaces/NoteActivity";
import type { PreparedTrackLookup } from "@/Application/Audio/Interfaces/PreparedTrackLookup";
import type { RenderPlanCompilation } from "@/Application/Audio/Interfaces/RenderPlanCompilation";
import type { StemMeasurementLookup } from "@/Application/Audio/Interfaces/StemMeasurementLookup";
import { RenderPlanCompiler } from "@/Application/Audio/Models/RenderPlanCompiler";
import { StemPlanBuilder } from "@/Application/Audio/Models/StemPlanBuilder";
import { StemWindows } from "@/Application/Audio/Models/StemWindows";
import type { StemAnalysisItem } from "@/Application/Ports/Interfaces/AnalysisPort";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { stemMetricsFixture } from "@test/Fakes/StemMetricsFixture";

const SECOND = 48_000;

const SONG = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C | F | G | C
track lead sound=synth/saw-lead role=lead
lead A notes "c5:1/4 e5:1/4 g5:1/4 c6:1/4"
`;

const PREPARED_SONG = `song tempo=120 key=C:major meter=4/4 seed=1 gen=1
form A:4
chords A: C | F | G | C
track lead sound=synth/saw-lead role=lead
track pad sound=synth/warm-pad role=pad
fx lead = eq 250:-3 | comp thr=-18 ratio=4
lead A notes "c5:1/4 e5:1/4 g5:1/4 c6:1/4"
pad A chord voicing=spread "1 . . . 1 . . ."
`;

function prepared(suffix: string | null): PreparedTrackLookup
{
  return { mode: "always", live: () => false, find: () => null, ...(suffix === null ? {} : { find: (key: string) => `@bounced/${key.slice(0, 6)}-${suffix}.wav` }) };
}

function measured(fresh: ReadonlySet<string>, failed: ReadonlySet<string> = new Set()): StemMeasurementLookup
{
  return {
    find: (key) => (fresh.has(key) ? { metrics: stemMetricsFixture(-20), fresh: true } : null),
    failure: (key) => (failed.has(key) ? "the stem did not render" : null),
  };
}

function compile(stems: StemMeasurementLookup, ready: PreparedTrackLookup | null): RenderPlanCompilation
{
  const score = ScoreParser.parse({ text: PREPARED_SONG });

  return RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [], stems, prepared: ready });
}

function pendingOf(compilation: RenderPlanCompilation, identity: string): StemAnalysisItem | undefined
{
  return compilation.automix.pending.find((item) => item.identity === identity);
}

describe("StemPlanBuilder", () => {
  it("measures a track from its prepared stem: only the track's own effects render again, keyed by what it holds", () => {
    const plain = pendingOf(compile(measured(new Set()), prepared(null)), "lead");
    const compilation = compile(measured(new Set()), prepared("a"));
    const stem = pendingOf(compilation, "lead");
    const chain = compilation.renderAhead.tracks.find((track) => track.track === "lead")?.chain ?? Number.NaN;

    expect(plain?.plan.tracks[0]?.instrument.kind).toBe("synth");
    expect(stem?.plan.tracks[0]?.instrument).toEqual({ kind: "stem", gainDb: 0, params: { path: expect.stringMatching(/-a\.wav$/u) as unknown } });
    expect(stem?.plan.tracks[0]?.inserts).toEqual(plain?.plan.tracks[0]?.inserts.slice(chain));
    expect(stem?.plan.tracks[0]?.inserts.map((insert) => insert.kind)).toEqual(["peq", "compressor"]);
    expect(stem?.plan.events).toEqual([]);
    expect(stem?.windows).toEqual(plain?.windows);
    expect(stem?.key).toBe(plain?.key);
    expect(pendingOf(compile(measured(new Set()), prepared("b")), "lead")?.key).toBe(stem?.key);
  });

  it("keeps a track's measurement whether it was taken live or from its stem", () => {
    const plain = pendingOf(compile(measured(new Set()), prepared(null)), "lead");
    const fromStem = compile(measured(new Set([plain?.key ?? ""])), prepared("a"));
    const live = compile(measured(new Set([plain?.key ?? ""])), prepared(null));

    for (const compilation of [fromStem, live]) {
      expect(pendingOf(compilation, "lead")).toBeUndefined();
      expect(compilation.automix.tracks.find((decision) => decision.track === "lead")?.state).toBe("measured");
    }
  });

  it("measures the mix with every ready stem in place of its track, under the key of the plain mix", () => {
    const unmeasured = compile(measured(new Set()), prepared("a"));
    const tracks = new Set(unmeasured.automix.pending.map((item) => item.key));
    const premaster = pendingOf(compile(measured(tracks), prepared("a")), PREMASTER_STEM);
    const plainTracks = new Set(compile(measured(new Set()), prepared(null)).automix.pending.map((item) => item.key));
    const plain = pendingOf(compile(measured(plainTracks), prepared(null)), PREMASTER_STEM);

    expect(premaster?.plan.tracks.map((track) => track.instrument.kind)).toEqual(["stem", "stem"]);
    expect(plain?.plan.tracks.map((track) => track.instrument.kind)).toEqual(["synth", "synth"]);
    expect(premaster?.key).toBe(plain?.key);
    expect(pendingOf(compile(measured(new Set([...tracks, plain?.key ?? ""])), prepared("a")), PREMASTER_STEM)).toBeUndefined();
  });

  it("measures the whole mix over its one window with the most note energy", () => {
    const score = ScoreParser.parse({ text: SONG });
    const plan = { ...RenderPlanCompiler.compile({ score, performed: ExpansionEngine.expand(score), dependencies: [] }).plan, durationFrames: 120 * SECOND };
    const burst = (atSeconds: number, weight: number): NoteActivity => ({ fromFrame: atSeconds * SECOND, toFrame: (atSeconds + 8) * SECOND, weight });
    const notes = [burst(5, 0.2), burst(50, 1), burst(95, 0.5)];
    const mix = StemPlanBuilder.mix(plan, "#premaster", [], notes);

    expect(StemWindows.candidates(notes, plan.durationFrames)).toHaveLength(3);
    expect(mix?.windows).toEqual([StemWindows.candidates(notes, plan.durationFrames)[0]]);
    expect(mix?.windows[0]?.fromFrame).toBeLessThanOrEqual(50 * SECOND);
  });
});
