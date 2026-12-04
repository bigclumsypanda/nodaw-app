import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";

const GEAR_SCORE = [
  "song tempo=120",
  "amp plexi = amp-0a1b2c3d-plexi-crunch.nam",
  "cab v30 = cab-0a1b2c3d-v30-sm57.wav",
  "track gtr sound=emily-guitar/clean role=lead chain=guitar-crunch amp=plexi cab=v30",
  "track bass sound=growly-bass/di role=bass cab=none",
  "",
].join("\n");

describe("ScoreGearParser", () => {
  it("parses amp and cabinet declarations and track keys and prints them back as a fixed point", () => {
    const score = ScoreParser.parse({ text: GEAR_SCORE });
    const printed = ScorePrinter.print({ score });

    expect(score.diagnostics).toEqual([]);

    expect(score.gear).toEqual([
      { kind: "amp", alias: "plexi", asset: "amp-0a1b2c3d-plexi-crunch.nam", line: 2 },
      { kind: "cab", alias: "v30", asset: "cab-0a1b2c3d-v30-sm57.wav", line: 3 },
    ]);

    expect(score.tracks.map((track) => [track.amp, track.cab])).toEqual([["plexi", "v30"], [null, "none"]]);
    expect(printed).toContain("amp plexi = amp-0a1b2c3d-plexi-crunch.nam\ncab v30 = cab-0a1b2c3d-v30-sm57.wav\n");
    expect(printed).toContain("chain=guitar-crunch amp=plexi cab=v30\n");
    expect(ScorePrinter.print({ score: ScoreParser.parse({ text: printed }) })).toBe(printed);
  });

  it("reports malformed, mismatched and duplicate lines and undeclared aliases", () => {
    const text = [
      "song tempo=120",
      "amp Plexi = amp-0a1b2c3d-x.nam",
      "amp plexi = cab-0a1b2c3d-x.wav",
      "amp none = amp-0a1b2c3d-x.nam",
      "amp plexi = amp-0a1b2c3d-x.nam",
      "amp plexi = amp-0a1b2c3d-y.nam",
      "amp other = amp-0a1b2c3d-x.wav",
      "track gtr sound=emily-guitar/clean role=lead amp=marshall",
    ].join("\n");

    const score = ScoreParser.parse({ text });

    expect(score.gear.map((gear) => gear.asset)).toEqual(["amp-0a1b2c3d-x.nam"]);
    expect(score.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(["syntax", "syntax", "syntax", "syntax", "syntax", "unknown-gear"]);
  });
});
