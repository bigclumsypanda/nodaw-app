import { describe, expect, it } from "vitest";

import { SongVocalMap } from "@/Application/Agents/Models/SongVocalMap";
import type { TakeClipSources } from "@/Application/Audio/Interfaces/TakeClipSources";
import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const ANALYSIS = {
  ...SyntheticTake.analysis({
    tempo: 100,
    tonic: 9,
    mode: "minor",
    sections: [
      { bars: 8, chords: ["9:min"], timbre: 1, loudness: -20, lyrics: null },
      { bars: 8, chords: ["5:maj"], timbre: 5, loudness: -12, lyrics: "hold on", melody: [0, 2, 4, 2] },
    ],
  }),
  stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] },
} as unknown as SongAnalysis;

const TAKES: TakeClipSources = {
  take: (fileId) => (fileId === "f3" ? { sha256: "c".repeat(64), name: "takeB.mp3", analysis: ANALYSIS, metadata: null, stems: { vocals: "a".repeat(64) }, clean: [] } : null),
  prepared: () => undefined,
  failure: () => undefined,
};

function voice(body: string): NonNullable<ReturnType<typeof SongVocalMap.of>>["map"]
{
  const score = ScoreParser.parse({ text: `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1\n${body}\ntake B = f3 "takeB.mp3"\ntrack vox take=B stem=vocals role=lead\n` });
  const performed = ExpansionEngine.expand(score);
  const track = score.tracks.find((entry) => entry.name === "vox");

  expect(score.diagnostics).toEqual([]);

  const result = track === undefined ? null : SongVocalMap.of({ score, performed, framesAt: TempoMapBuilder.build(score, performed).framesAt, track, takes: TAKES });

  expect(result).not.toBeNull();

  return result?.map ?? { bars: [], sections: [], gaps: [], units: { mix: 1, vocal: 1, pitch: 1 } };
}

describe("SongVocalMap", () => {
  it("puts the take's sung bars on the song bars their clip plays, transposed into the song's key", () => {
    const map = voice("form verse:4 chorus:8\nchords verse: i\nchords chorus: VI\nvox chorus audio from=9 bars=8");

    expect(map.bars.map((bar) => bar.from)).toEqual([5, 6, 7, 8, 9, 10, 11, 12]);
    expect(map.bars.every((bar) => bar.label === "chorus" && bar.energy.sung > 0.8)).toBe(true);
    expect(map.sections).toHaveLength(1);
    expect(map.sections[0]?.energy.register?.median).toBe(71 + 3);
    expect(map.sections[0]?.sungBars).toBe(8);
  });

  it("follows at= and beat=: a clip starting on the third beat of the section's third bar covers half of that bar", () => {
    const map = voice("form verse:4 chorus:8\nchords verse: i\nchords chorus: VI\nvox chorus audio from=9 bars=4 at=3 beat=3");

    expect(map.bars[0]?.from).toBe(7);
    expect(map.bars[0]?.covered).toBeCloseTo(0.5, 2);
    expect(map.bars.at(-1)?.from).toBe(11);
  });

  it("follows a clip carried over the next section across a tempo change", () => {
    const map = voice("form verse:4 chorus:4 bridge:4\nsection bridge tempo=150\nchords verse: i\nchords chorus: VI\nchords bridge: iv\nvox chorus audio from=9 bars=8");

    expect(map.bars.map((bar) => `${bar.label}:${bar.from}`)).toEqual(["chorus:5", "chorus:6", "chorus:7", "chorus:8", "bridge:9", "bridge:10", "bridge:11", "bridge:12"]);
    expect(map.bars.every((bar) => bar.covered > 0.99)).toBe(true);
    expect(map.sections.map((section) => section.label)).toEqual(["chorus", "bridge"]);
  });

  it("maps a clip played as it is (warp=off) by seconds", () => {
    const map = voice("form verse:4 chorus:8\nchords verse: i\nchords chorus: VI\nvox chorus audio warp=off offset=19.2 bars=4");

    expect(map.bars.map((bar) => bar.from)).toEqual([5, 6, 7, 8]);
    expect(map.bars.every((bar) => bar.energy.sung > 0.8)).toBe(true);
    expect(map.sections[0]?.energy.register?.median).toBe(71);
  });

  it("transposes each clip on its own before a section's register is read", () => {
    const map = voice("form verse:4 chorus:8\nchords verse: i\nchords chorus: VI\nvox verse audio from=9 bars=8\nvox chorus audio from=9 bars=4 at=5 semitones=12");
    const chorus = map.sections.find((section) => section.label === "chorus");

    expect(map.bars.filter((bar) => bar.label === "chorus").map((bar) => bar.energy.register?.median)).toEqual([74, 74, 74, 74, 83, 83, 83, 83]);
    expect(chorus?.energy.register?.high).toBe(85);
    expect(chorus?.energy.register?.peak.pitch).toBe(85);
    expect(chorus?.energy.register?.peak.time).toBeGreaterThanOrEqual(16);
  });
});
