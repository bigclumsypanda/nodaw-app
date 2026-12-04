import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import { BATTLE_SCORE, EXAMPLE_SCORE, KEYCHANGE_SCORE, SPEC_EXAMPLE_SCORE } from "@test/ScoreFixtures";

describe("ScorePrinter", () => {
  it("prints the canonical example back identically", () => {
    const score = ScoreParser.parse({ text: EXAMPLE_SCORE });

    expect(score.diagnostics).toEqual([]);
    expect(ScorePrinter.print({ score })).toBe(EXAMPLE_SCORE);
  });

  it("normalizes the verbatim spec example to the canonical fixture", () => {
    const score = ScoreParser.parse({ text: SPEC_EXAMPLE_SCORE });

    expect(score.diagnostics).toEqual([]);
    expect(ScorePrinter.print({ score })).toBe(EXAMPLE_SCORE);
  });

  it.each([
    ["example", EXAMPLE_SCORE],
    ["battle", BATTLE_SCORE],
    ["keychange", KEYCHANGE_SCORE],
  ])("prints the %s fixture to a fixed point", (_name, text) => {
    expect(ScoreParser.parse({ text }).diagnostics).toEqual([]);

    const once = ScorePrinter.print({ score: ScoreParser.parse({ text }) });
    const twice = ScorePrinter.print({ score: ScoreParser.parse({ text: once }) });

    expect(twice).toBe(once);
  });

  it("reaches a fixed point after one pass on shorthand input", () => {
    const shorthand = "song tempo=120 key=C:major\nform A:4\nchords A: I\ntrack pad sound=x role=pad\npad A,B chord\n";
    const once = ScorePrinter.print({ score: ScoreParser.parse({ text: shorthand }) });
    const twice = ScorePrinter.print({ score: ScoreParser.parse({ text: once }) });

    expect(twice).toBe(once);
    expect(once).toContain("pad A chord");
    expect(once).toContain("pad B chord");
  });

  it("round-trips a track's recorded articulation and instrument chain", () => {
    const text = "song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:1\ntrack strings sound=sfz/vsco-strings/violins role=pad articulation=pizzicato chain=none\n";
    const score = ScoreParser.parse({ text });

    expect(score.tracks[0]?.articulation).toBe("pizzicato");
    expect(score.tracks[0]?.chain).toBe("none");
    expect(ScorePrinter.print({ score })).toBe(text);
  });

  it("round-trips the bare performed flag", () => {
    const text = "song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:1\ntrack lead sound=x role=lead\nlead A notes performed c4:1/4:v80\n";
    const printed = ScorePrinter.print({ score: ScoreParser.parse({ text }) });

    expect(printed).toBe(text);
  });
});
