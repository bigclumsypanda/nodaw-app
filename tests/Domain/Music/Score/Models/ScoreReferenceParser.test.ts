import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";

const BANDS = Array.from({ length: 30 }, (_, band) => -20 - band).join(",");
const HEAD = "song tempo=120 key=C:major meter=4/4 swing=0 seed=1 gen=1\nform A:1\n";

describe("reference lines", () => {
  it("parses a measured profile and prints it back unchanged", () => {
    const text = `${HEAD}reference club asset=reference-0a1b2c3d.mp3 lufs=-9.4 lra=4.5 crest=8.1 width=0.2 bands=${BANDS}\nmaster reference=club\n`;
    const score = ScoreParser.parse({ text });

    expect(score.diagnostics).toEqual([]);
    expect(score.references[0]).toMatchObject({ name: "club", asset: "reference-0a1b2c3d.mp3", lufs: -9.4, lra: 4.5, crestDb: 8.1, width: 0.2 });
    expect(score.references[0]?.bandsDb).toHaveLength(30);
    expect(ScorePrinter.print({ score })).toBe(text);
  });

  it("drops a line with a missing band or an out-of-range figure and says why", () => {
    const short = ScoreParser.parse({ text: `${HEAD}reference club lufs=-9 lra=4 crest=8 width=0.2 bands=-20,-21\n` });
    const loud = ScoreParser.parse({ text: `${HEAD}reference club lufs=4 lra=4 crest=8 width=0.2 bands=${BANDS}\n` });

    expect(short.references).toEqual([]);
    expect(short.diagnostics[0]?.message).toContain("needs 30 bands");
    expect(loud.diagnostics[0]?.message).toContain("needs lufs");
  });
});
