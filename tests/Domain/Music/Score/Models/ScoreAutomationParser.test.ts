import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function parse(lines: string)
{
  return ScoreParser.parse({ text: `${EXAMPLE_SCORE}\n${lines}` });
}

describe("ScoreAutomationParser", () => {
  it("reads ramps over a section and points at bars and beats", () => {
    const score = parse("auto pad.filter A 0.8 -> 0 shape=exp\nauto lead.pan B#2 -0.6@1 0.6@5 0@8.3 1@end");

    expect(score.diagnostics).toEqual([]);

    expect(score.automation.map((lane) => ({ ...lane, line: 0 }))).toEqual([
      { track: "pad", target: "filter", section: "A", occurrence: null, points: [{ bar: 1, beat: 1, value: 0.8 }, { bar: null, beat: 1, value: 0 }], shape: "exp", line: 0 },
      {
        track: "lead",
        target: "pan",
        section: "B",
        occurrence: 2,
        points: [{ bar: 1, beat: 1, value: -0.6 }, { bar: 5, beat: 1, value: 0.6 }, { bar: 8, beat: 3, value: 0 }, { bar: null, beat: 1, value: 1 }],
        shape: null,
        line: 0,
      },
    ]);
  });

  it("prints a fixed point", () => {
    const text = `${EXAMPLE_SCORE}\nauto pad.filter A 0.8 -> 0 shape=exp\nauto lead.pan B#2 -0.6@1 0.6@5 0@8.3 1@end`;
    const once = ScorePrinter.print({ score: ScoreParser.parse({ text }) });

    expect(once).toContain("auto pad.filter A 0.8 -> 0 shape=exp");
    expect(once).toContain("auto lead.pan B#2 -0.6@1 0.6@5 0@8.3 1@end");
    expect(ScorePrinter.print({ score: ScoreParser.parse({ text: once }) })).toBe(once);
  });

  it("refuses unknown targets, values out of range and points out of order", () => {
    for (const line of ["auto pad.wobble A 0 -> 1", "auto pad.pan A -2 -> 0", "auto pad.level A 0@5 -3@2", "auto pad A 0 -> 1", "auto pad.level 0 -> 1 x", "auto pad.gate A 0.5@0"]) {
      expect(parse(line).diagnostics.length, line).toBeGreaterThan(0);
    }
  });

  it("names an effect parameter by slot name or kind and checks it against the chain", () => {
    const errors = (lines: string): string[] =>
      ScoreParser.parse({ text: `${EXAMPLE_SCORE}fx lead = comp@glue thr=-18 | sat | eq 300:+2\n${lines}\n` }).diagnostics.map((diagnostic) => diagnostic.message);

    expect(errors("auto lead.fx.glue.thr A -30 -> -10\nauto lead.fx.sat.drive A 0 -> 12\nauto lead.fx.eq.band1.gain A 2 -> -6")).toEqual([]);
    expect(errors("auto lead.fx.glue.thr A -90 -> -10")[0]).toContain("-60..0");
    expect(errors("auto lead.fx.delay.mix A 0 -> 1")[0]).toContain("no `delay` effect");
    expect(errors("auto lead.fx.glue.att A 1 -> 10")[0]).toContain("moves thr, ratio, mix");
    expect(errors("auto lead.fx.eq.band2.gain A 0 -> 1")[0]).toContain("no band 2");
  });

  it("reads lines of a bus and the master, and lanes that follow a track's macro", () => {
    const errors = (lines: string): string[] =>
      ScoreParser.parse({ text: `${EXAMPLE_SCORE}macro lead.grit = fx.sat.drive range=0..18\nmacro lead.tone = sound.attack range=0..1\nfx lead = sat\n${lines}\n` }).diagnostics.map((diagnostic) =>
        diagnostic.message
      );

    expect(errors("auto bus:drums.level A -6 -> 0\nauto master.filter B 0 -> 1\nauto master.lowcut A 0.2@1\nauto lead.grit A 0 -> 1")).toEqual([]);
    expect(errors("auto bus:strings.level A -6 -> 0")[0]).toContain("is not a track, a bus");
    expect(errors("auto master.pan A -1 -> 1")[0]).toContain("moves level, filter, lowcut");
    expect(errors("auto lead.nothing A 0 -> 1")[0]).toContain("no macro `nothing`");
    expect(errors("auto lead.Grit A 0 -> 1")[0]).toContain("no macro `Grit` to automate (it has `grit`)");
    expect(errors("auto lead.tone A 0 -> 1")[0]).toContain("moves `sound.attack`");
    expect(errors("auto lead.grit A 0 -> 2")[0]).toContain("0..1");
  });
});
