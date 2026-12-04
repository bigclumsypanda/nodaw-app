import { describe, expect, it } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { TAKE_SKETCH } from "@/Domain/Music/Takes/Config/TakeSketchConfig";
import type { TakeAnalysis } from "@/Domain/Music/Takes/Interfaces/TakeAnalysis";
import { TakeSketchBuilder } from "@/Domain/Music/Takes/Models/TakeSketchBuilder";
import { ReferenceSongBench } from "@test/Bench/ReferenceSongBench";
import { SyntheticTake } from "@test/Takes/SyntheticTake";
import type { SyntheticSection } from "@test/Takes/Types/SyntheticSection";

const LOOP: readonly string[] = ["0:maj", "5:maj", "9:min", "7:maj"];
const CHORUS_WORDS = "look around you look beyond the light we found";

function section(bars: number, chords: readonly string[], sound: { readonly timbre: number; readonly loudness: number }, lyrics: string | null = null): SyntheticSection
{
  return { bars, chords, timbre: sound.timbre, loudness: sound.loudness, lyrics };
}

function sketch(analysis: TakeAnalysis): ReturnType<typeof TakeSketchBuilder.build>
{
  return TakeSketchBuilder.build({ name: "take.mp3", analysis, metadata: null });
}

function problems(score: string): string[]
{
  return ReferenceSongBench.diagnostics(ReferenceSongBench.compile({ name: "take", text: score, sounds: new Map() }, ContentCatalog.EMPTY));
}

describe("TakeSketchBuilder", () => {
  it("writes a clear I–IV–vi–V loop as one chord loop in a score that parses and compiles", () => {
    const quiet = { timbre: 10, loudness: -18 };
    const result = sketch(SyntheticTake.analysis({ tempo: 100, tonic: 0, mode: "major", sections: [section(16, LOOP, quiet)] }));

    expect(result.score).toContain("song tempo=100 key=C:major meter=4/4");
    expect(result.score).toMatch(/chords \w+: I \| IV \| vi \| V\n/u);
    expect(result.score).toContain("drums ");
    expect(result.score).toMatch(/bass \w+ line oct=/u);
    expect(problems(result.score)).toEqual([]);
  });

  it("names the repeated sung, louder material with repeated lyrics the chorus, and the unsung edges intro and outro", () => {
    const verse = { timbre: 20, loudness: -16 };
    const chorus = { timbre: 60, loudness: -10 };
    const edge = { timbre: 90, loudness: -20 };

    const analysis = SyntheticTake.analysis({
      tempo: 120,
      tonic: 9,
      mode: "minor",
      sections: [
        section(4, ["9:min", "5:maj"], edge),
        section(8, ["9:min", "7:maj", "5:maj", "4:min"], verse, "walking down the empty road at night"),
        { ...section(8, ["5:maj", "0:maj", "7:maj", "9:min"], chorus, CHORUS_WORDS), melody: [7, 7, 5, 3] },
        section(8, ["9:min", "7:maj", "5:maj", "4:min"], verse, "every window holds a different light"),
        { ...section(8, ["5:maj", "0:maj", "7:maj", "9:min"], chorus, CHORUS_WORDS), melody: [7, 7, 5, 3] },
        section(4, ["9:min", "5:maj"], edge),
      ],
    });

    const result = sketch(analysis);
    const roles = result.sections.map((entry) => `${entry.role}:${entry.bars}`);

    expect(roles).toEqual(["intro:4", "verse:8", "chorus:8", "verse:8", "chorus:8", "outro:4"]);
    expect(result.score).toContain("form intro:4 verse:8 chorus:8 verse:8 chorus:8 outro:4");
    expect(result.score).toContain("chords chorus: bVI | bIII | bVII | i");
    expect(result.score).toMatch(/lead chorus melody oct=/u);
    expect(result.card).toContain('chorus (13–20) "look around you');
    expect(problems(result.score)).toEqual([]);
  });

  it("takes a single-note instrumental riff as the lead and says where it came from", () => {
    const riff = [0, 3, 7, 10, 12, 10, 7, 3];
    const result = sketch(SyntheticTake.analysis({ tempo: 90, tonic: 2, mode: "minor", sections: [{ ...section(8, ["2:min", "10:maj"], { timbre: 30, loudness: -14 }), riff }] }));

    expect(result.score).toMatch(/lead \w+ melody oct=/u);
    expect(result.card).toContain("lead from the instrumental stem (single notes on 100 % of its onsets)");
    expect(result.card).toContain("no lyrics");
    expect(problems(result.score)).toEqual([]);
  });

  it("has no lead without a sung or single-note line", () => {
    const result = sketch(SyntheticTake.analysis({ tempo: 90, tonic: 2, mode: "minor", sections: [section(8, ["2:min", "10:maj"], { timbre: 30, loudness: -14 })] }));

    expect(result.score).not.toContain("track lead");
    expect(result.score).toContain("track drums");
    expect(result.card).toContain("no lead line");
  });

  it("regroups the bars to the metadata's meter, or keeps the heard one when it does not fit", () => {
    const analysis = SyntheticTake.analysis({ tempo: 120, tonic: 0, mode: "major", sections: [section(12, LOOP, { timbre: 10, loudness: -15 })] });
    const waltz = TakeSketchBuilder.build({ name: "take.mp3", analysis, metadata: { tempo: null, key: null, meter: { beatsPerBar: 3, beatUnit: 4 }, sections: [] } });
    const drums = /drums \w+ "([^"]+)"/u.exec(waltz.score)?.[1] ?? "";

    expect(waltz.score).toContain("meter=3/4");
    expect(drums.split("|")[0]?.trim().split(/\s+/u)).toHaveLength(12);
    expect(waltz.card).toContain("the bars are regrouped to the metadata's 3/4");
    expect(waltz.card).toContain("From the generator's metadata file next to the take: meter.");
    expect(problems(waltz.score)).toEqual([]);
    expect(waltz.sectionStarts).toEqual(waltz.sections.map((section) => (section.startBar - 1) * 1.5));

    const odd = TakeSketchBuilder.build({ name: "take.mp3", analysis, metadata: { tempo: null, key: null, meter: { beatsPerBar: 7, beatUnit: 8 }, sections: [] } });

    expect(odd.score).toContain("meter=4/4");
    expect(odd.card).toContain("does not fit the beats heard");
  });

  it("keeps every part of a long take with new material in each section bounded, the sketch complete and the details exact", () => {
    const sections = Array.from({ length: 30 }, (_, index) => ({
      ...section(
        8,
        [`${index % 12}:maj`, `${(index + 5) % 12}:min`, `${(index + 7) % 12}:maj`],
        { timbre: 10 + 7 * index, loudness: -20 + (index % 9) },
        `verse line ${index} with its own words about the road and the river`,
      ),
      melody: [index % 7, (index + 2) % 9, (index * 3) % 11, 5, (index + 4) % 12, 2, (index * 5) % 10, 0, 7, (index + 1) % 6, 3, 4, 9, 11, 1, 6],
    }));

    const result = sketch(SyntheticTake.analysis({ tempo: 128, tonic: 4, mode: "major", sections }));

    expect(result.parts.length).toBeGreaterThan(sections.length / 4);
    expect(Math.max(...result.parts.map((part) => part.length))).toBeLessThanOrEqual(TAKE_SKETCH.cardChars);
    expect(result.card).toBe(result.parts[0]);
    expect(result.parts.join("\n")).toContain(result.score.split("\n").at(-1) ?? "");
    expect(result.details[0]?.text).toMatch(/bass [A-G]#?\d@1\+[\d.]+ \.90/u);
    expect(result.details[0]?.text).toMatch(/drums 1 k100 h70/u);
    expect(problems(result.score)).toEqual([]);
  });

  it("says when the tempo drifts and writes the median tempo", () => {
    const result = sketch(SyntheticTake.analysis({ tempo: 100, tonic: 0, mode: "major", drift: 0.02, sections: [section(16, LOOP, { timbre: 10, loudness: -15 })] }));

    expect(result.card).toContain("tempo drifts");
    expect(result.score).toContain("song tempo=100 ");
  });

  it("hears a swung groove as swing8 and a straight one as no feel", () => {
    const sound = { timbre: 10, loudness: -15 };

    expect(sketch(SyntheticTake.analysis({ tempo: 120, tonic: 7, mode: "major", swing: true, sections: [section(8, LOOP, sound)] })).score).toContain(" feel=swing8");
    expect(sketch(SyntheticTake.analysis({ tempo: 120, tonic: 7, mode: "major", sections: [section(8, LOOP, sound)] })).score).not.toContain("feel=");
  });

  it("gives the same text for the same analysis", () => {
    const analysis = SyntheticTake.analysis({ tempo: 128, tonic: 4, mode: "major", sections: [section(16, LOOP, { timbre: 10, loudness: -14 }, "la la la")] });

    expect(sketch(analysis)).toEqual(sketch(analysis));
  });
});
