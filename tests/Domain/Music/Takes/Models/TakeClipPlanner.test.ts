import { describe, expect, it } from "vitest";

import type { TakeClipInput } from "@/Domain/Music/Takes/Interfaces/TakeClipInput";
import { TakeClipPlanner } from "@/Domain/Music/Takes/Models/TakeClipPlanner";
import type { TakeClipPlan } from "@/Domain/Music/Takes/Types/TakeClipPlan";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const ANALYSIS = SyntheticTake.analysis({
  tempo: 100,
  tonic: 9,
  mode: "minor",
  sections: [
    { bars: 8, chords: ["9:min"], timbre: 1, loudness: -20, lyrics: null },
    { bars: 8, chords: ["5:maj"], timbre: 5, loudness: -12, lyrics: "hold on" },
  ],
});

const BAR = 2.4;

const STEMS = { drums: "d".repeat(64), bass: "b".repeat(64), other: "o".repeat(64), vocals: "v".repeat(64) };

const TAKE_SHA = "f".repeat(64);

function plan(overrides: {
  readonly params?: TakeClipInput["params"];
  readonly section?: Partial<TakeClipInput["section"]>;
  readonly following?: TakeClipInput["following"];
  readonly stem?: string;
  readonly clean?: TakeClipInput["take"]["cleanVocals"];
  readonly stems?: TakeClipInput["take"]["stems"];
  readonly analysed?: boolean;
} = {}): TakeClipPlan
{
  return TakeClipPlanner.plan({
    take: { name: "B", sha256: TAKE_SHA, analysis: overrides.analysed === false ? null : ANALYSIS, metadata: null, cleanVocals: overrides.clean ?? [], stems: overrides.stems ?? STEMS },
    stem: overrides.stem ?? "vocals",
    params: overrides.params ?? { from: 9, bars: 8 },
    section: { bars: 8, tempo: 120, meterNum: 4, meterDen: 4, keyTonic: 0, keyMode: "minor", ...overrides.section },
    following: overrides.following ?? [],
  });
}

function ok(result: TakeClipPlan): Extract<TakeClipPlan, { ok: true }>
{
  if (!result.ok) {
    throw new Error(result.reason);
  }

  return result;
}

describe("TakeClipPlanner", () => {
  it("lands the take's beats of the named bars on the song's beats and moves the take into the song's key", () => {
    const chorus = ok(plan());

    expect(chorus.sourceBeats).toHaveLength(33);
    expect(chorus.sourceBeats[0]).toBeCloseTo(8 * BAR);
    expect(chorus.sourceBeats[32]).toBeCloseTo(16 * BAR);
    expect(chorus.sourceBeats[1]! - chorus.sourceBeats[0]!).toBeCloseTo(0.6);
    expect(chorus.targetBeats[1]).toBeCloseTo(0.5);
    expect(chorus.targetBeats[32]).toBeCloseTo(16);
    expect(chorus.semitones).toBe(3);

    expect(chorus).toMatchObject({
      file: "vocals.flac",
      sourceSha256: STEMS.vocals,
      missing: false,
      separation: "fast",
      keepFormants: true,
      playSeconds: 16,
      gainDb: 0,
      fadeInSeconds: 0.01,
      fadeOutSeconds: 0.01,
      warnings: [],
    });

    expect(chorus.clean?.start).toBeCloseTo(8 * BAR - 2);
    expect(chorus.clean?.end).toBeCloseTo(16 * BAR + 2);
  });

  it("starts a clip on a later beat of its bar without preparing it again, and refuses a beat past the bar", () => {
    const onBar = ok(plan({ params: { from: 9, bars: 8, at: 2 } }));
    const onBeat = ok(plan({ params: { from: 9, bars: 8, at: 2, beat: 3 } }));

    expect(onBar.atSeconds).toBeCloseTo(2);
    expect(onBeat.atSeconds).toBeCloseTo(3);
    expect(onBeat.targetBeats).toEqual(onBar.targetBeats);
    expect(plan({ params: { from: 9, bars: 8, beat: 5 } })).toMatchObject({ ok: false, reason: "beat=5 is past the bar's 4 beats." });
  });

  it("refuses bars the take does not have and a section of another meter", () => {
    expect(plan({ params: { from: 13, bars: 8 } })).toEqual({ ok: false, reason: "Take B has 16 bars; from=13 bars=8 reaches bar 20." });
    expect(plan({ section: { meterNum: 3 } })).toEqual({ ok: false, reason: "Take B is in 4/4 and this section in 3/4; a clip keeps its meter, so it cannot play here." });
    expect(plan({ params: { from: 9, bars: 8, at: 9 } })).toEqual({ ok: false, reason: "at=9 is past the section's 8 bars." });
  });

  it("warns when the stretch or the shift will not sound natural, and when the modes differ", () => {
    const fast = ok(plan({ section: { tempo: 210, keyTonic: 3, keyMode: "major" }, params: { from: 9, bars: 8, semitones: 6 } }));

    expect(fast.semitones).toBe(6);

    expect(fast.warnings).toEqual([
      "Take B plays at 2.10× its tempo (100 → 210 BPM); stretching sounds natural between 0.75× and 1.5×.",
      "Take B is in A minor and the song in a major key; the vocals keep their own mode.",
      "Take B moves up 6 semitones; shifts beyond ±5 sound less natural.",
    ]);
  });

  it("plays a clean vocal that covers the clip, waits for one with separation=clean, and never moves drums", () => {
    const covering = { start: 8 * BAR - 2, end: 16 * BAR + 2, sha256: "0a1b2c3d".repeat(8) };
    const clean = ok(plan({ clean: [covering] }));

    expect(clean).toMatchObject({
      file: `vocals.clean.${Math.round(covering.start * 1000)}-${Math.round(covering.end * 1000)}.0a1b2c3d.flac`,
      sourceSha256: covering.sha256,
      separation: "clean",
      clean: null,
    });

    expect(clean.fileStartSeconds).toBeCloseTo(covering.start);
    expect(ok(plan({ params: { from: 9, bars: 8, separation: "clean" } })).file).toBeNull();
    expect(ok(plan({ params: { from: 9, bars: 8, separation: "fast" } }))).toMatchObject({ file: "vocals.flac", clean: null });
    expect(ok(plan({ stem: "drums" }))).toMatchObject({ file: "drums.flac", semitones: 0, keepFormants: false, clean: null });
  });

  it("plays only stems that are on this computer, and asks for a clean vocal it lacks", () => {
    const elsewhere = ok(plan({ stems: {}, clean: [{ start: 0, end: 4, sha256: "c".repeat(64) }] }));

    expect(elsewhere).toMatchObject({ file: null, missing: true, sourceSha256: null });
    expect(elsewhere.clean).not.toBeNull();
    expect(ok(plan({ stem: "drums", stems: { vocals: STEMS.vocals } }))).toMatchObject({ file: null, missing: true });
  });

  it("keeps the take's own speed with warp=off and stops a longer clip at the song's end", () => {
    const loose = ok(plan({ params: { from: 9, bars: 8, warp: "off", at: 5 } }));

    expect(loose.sourceBeats).toHaveLength(2);
    expect(loose.targetBeats[1]).toBeCloseTo(8 * BAR);
    expect(loose.atSeconds).toBeCloseTo(8);
    expect(loose.playSeconds).toBeCloseTo(8);
    expect(loose.warnings).toEqual(["The clip from take B runs past the song's end; it stops there."]);
    expect(ok(plan({ params: { from: 9, bars: 8, warp: "off" }, following: [{ section: "out", bars: 8, tempo: 120, meterNum: 3, meterDen: 4 }] })).warnings).toEqual([]);
    expect(ok(plan({ params: { from: 9, bars: 8, warp: "off", at: 5, beat: 3 } })).playSeconds).toBeCloseTo(7);
  });

  it("plays on over the following sections at their tempos, so one clip carries the whole take", () => {
    const whole = ok(plan({ params: { from: 1, bars: 16 }, section: { bars: 4 }, following: [{ section: "chorus", bars: 12, tempo: 90, meterNum: 4, meterDen: 4 }] }));

    expect(whole.sourceBeats).toHaveLength(65);
    expect(whole.sourceBeats[64]).toBeCloseTo(16 * BAR);
    expect(whole.targetBeats[16]).toBeCloseTo(8);
    expect(whole.targetBeats[17]! - whole.targetBeats[16]!).toBeCloseTo(60 / 90);
    expect(whole.playSeconds).toBeCloseTo(8 + 12 * (240 / 90));
    expect(whole.warnings).toEqual([]);
  });

  it("stops a warped clip where the song changes meter or ends, and says so", () => {
    const bridge = ok(plan({ params: { from: 1, bars: 8 }, section: { bars: 4 }, following: [{ section: "bridge", bars: 4, tempo: 120, meterNum: 3, meterDen: 4 }] }));

    expect(bridge.targetBeats).toHaveLength(17);
    expect(bridge.playSeconds).toBeCloseTo(8);
    expect(bridge.warnings).toEqual(["The clip from take B stops after 4 of its 8 bars: the bridge is in 3/4."]);
    expect(ok(plan({ params: { from: 1, bars: 8 }, section: { bars: 4 } })).warnings).toEqual(["The clip from take B stops after 4 of its 8 bars: the song ends."]);
  });

  it("plays the take's own file as it is without its analysis, from an offset for some song bars or to the end", () => {
    const asIs = ok(plan({ stem: "original", analysed: false, params: { warp: "off", offset: 3 }, following: [{ section: "out", bars: 2, tempo: 60, meterNum: 3, meterDen: 4 }] }));

    expect(asIs).toMatchObject({ file: "original", sourceSha256: TAKE_SHA, missing: false, semitones: 0, keepFormants: false, clean: null, warnings: [] });
    expect(asIs.sourceBeats).toEqual([3, 3 + 16 + 6]);
    expect(asIs.targetBeats).toEqual([0, 22]);
    expect(ok(plan({ stem: "original", analysed: false, params: { warp: "off", bars: 2, at: 3 } })).playSeconds).toBeCloseTo(4);
    expect(plan({ stem: "original", analysed: false, params: { from: 1, bars: 2 } })).toEqual({ ok: false, reason: "Take B is not analyzed yet; its bars play once it is." });
    expect(plan({ stem: "original", params: {} }).ok).toBe(false);
    expect(TakeClipPlanner.needsAnalysis("original", { warp: "off" })).toBe(false);
    expect(TakeClipPlanner.needsAnalysis("original", { from: 1, bars: 2 })).toBe(true);
    expect(TakeClipPlanner.needsAnalysis("vocals", { warp: "off" })).toBe(true);
  });

  it("plays a take's two-beat bar at its pace on a 2/4 bar of the song, on through it, and says where it is stretched", () => {
    const lengths = ANALYSIS.bars.map((_, index) => (index === 11 ? BAR / 2 : BAR));
    const starts = lengths.map((_, index) => lengths.slice(0, index).reduce((sum, length) => sum + length, 0));
    const bars = ANALYSIS.bars.map((bar, index) => ({ ...bar, start: starts[index]!, end: starts[index]! + lengths[index]! }));
    const turn = { ...ANALYSIS, bars, grid: { ...ANALYSIS.grid, beats: Array.from({ length: 62 }, (_, beat) => beat * 0.6) } };

    const take = (section: Partial<TakeClipInput["section"]>, following: TakeClipInput["following"], params: TakeClipInput["params"]) =>
      TakeClipPlanner.plan({
        take: { name: "B", sha256: TAKE_SHA, analysis: turn, metadata: null, cleanVocals: [], stems: STEMS },
        stem: "vocals",
        params,
        section: { bars: 3, tempo: 100, meterNum: 4, meterDen: 4, keyTonic: 9, keyMode: "minor", ...section },
        following,
      });

    const through = ok(
      take({ bars: 3 }, [{ section: "turn", bars: 1, tempo: 100, meterNum: 2, meterDen: 4 }, { section: "chorus", bars: 4, tempo: 100, meterNum: 4, meterDen: 4 }], { from: 9, bars: 8 }),
    );

    expect(through.playSeconds).toBeCloseTo(7 * BAR + BAR / 2, 3);
    expect(through.warnings).toEqual([]);
    expect(ok(take({ bars: 1, meterNum: 2 }, [], { from: 12, bars: 1 })).playSeconds).toBeCloseTo(BAR / 2, 3);
    expect(take({ bars: 1, meterNum: 2 }, [], { from: 11, bars: 1 }).ok).toBe(false);

    const stretched = ok(take({ bars: 8 }, [], { from: 9, bars: 8 }));

    expect(stretched.warnings).toEqual([
      'Take B\'s bar 12 has 2 beats and lands on a 4/4 bar, so it plays at 0.50× its tempo: give the song a 2/4 bar there (a one-bar section, set_song sections "turn meter=2/4"); the clip plays on through it.',
    ]);
  });

  it("keeps the pace of the take's last bar when the file ends inside it: no stretch onto a whole song bar", () => {
    const bars = ANALYSIS.bars.map((bar, index) => (index === 15 ? { ...bar, end: bar.start + 0.6 } : bar));
    const cut = { ...ANALYSIS, bars, durationSeconds: 15 * BAR + 0.6, grid: { ...ANALYSIS.grid, beats: ANALYSIS.grid.beats.filter((beat) => beat < 15 * BAR + 0.6) } };

    const result = ok(TakeClipPlanner.plan({
      take: { name: "B", sha256: TAKE_SHA, analysis: cut, metadata: null, cleanVocals: [], stems: STEMS },
      stem: "vocals",
      params: { from: 13, bars: 4 },
      section: { bars: 4, tempo: 100, meterNum: 4, meterDen: 4, keyTonic: 9, keyMode: "minor" },
      following: [],
    }));

    expect(result.playSeconds).toBeCloseTo(3 * BAR + 0.6, 3);
    expect(result.targetBeats.at(-1)).toBeCloseTo(3 * BAR + 0.6, 3);
    expect(result.warnings.filter((warning) => warning.includes("its tempo"))).toEqual([]);
  });
});
