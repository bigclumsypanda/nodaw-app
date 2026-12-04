import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const CHAINS = [
  "fx lead = eq hp=90 250:-3:q1.2 3000:+1.5 10k:+2:highshelf | comp@glue thr=-18 ratio=4 att=10 rel=120 makeup=2 | sat drive=4 tone=0.6 mix=0.5 | delay 1/8. pingpong fb=0.3 mix=0.18 damp=0.4 | plugin dragonfly-plate/vocal",
  "fx drums/intense = comp off thr=-12 ratio=2 mix=0.6 sc=bass | transient attack=0.3 | aw totape9 flutter=0.2 input=0.5 | reverb plate-dark mix=0.2 pre=20 | width width=1.4 mono=120 | limit ceiling=-2",
];

describe("ScoreFxParser", () => {
  it("reads effect chains and prints them canonically as a fixed point", () => {
    const score = ScoreParser.parse({ text: `${EXAMPLE_SCORE}${CHAINS.join("\n")}\n` });
    const printed = ScorePrinter.print({ score });

    expect(score.diagnostics).toEqual([]);

    expect(score.effects.map((chain) => [chain.target, chain.slots.map((slot) => slot.kind)])).toEqual([
      ["lead", ["eq", "comp", "sat", "delay", "plugin"]],
      ["drums/intense", ["comp", "transient", "aw", "reverb", "width", "limit"]],
    ]);

    expect(score.effects[0]?.slots[0]).toMatchObject({
      params: { hp: 90 },
      bands: [{ hz: 250, gainDb: -3, q: 1.2, shape: "bell" }, { hz: 3000, gainDb: 1.5, q: 1, shape: "bell" }, { hz: 10_000, gainDb: 2, q: 0.71, shape: "highshelf" }],
    });

    expect(score.effects[1]?.slots[0]).toMatchObject({ bypass: true, words: { sc: "bass" } });

    expect(printed).toContain(
      "fx lead = eq 250:-3:q1.2 3k:+1.5 10k:+2:highshelf hp=90 | comp@glue thr=-18 ratio=4 att=10 rel=120 makeup=2 | sat drive=4 tone=0.6 mix=0.5 | delay 1/8. pingpong fb=0.3 mix=0.18 damp=0.4 | plugin dragonfly-plate/vocal\n",
    );

    expect(printed).toContain("aw totape9 input=0.5 flutter=0.2");
    expect(ScorePrinter.print({ score: ScoreParser.parse({ text: printed }) })).toBe(printed);
  });

  it("keeps clip lines of a track named fx and refuses malformed chains with a reason", () => {
    const named = ScoreParser.parse({ text: `${EXAMPLE_SCORE}track fx sound=synth/warm-pad role=fx\nfx A notes "c4:1"\n` });

    expect(named.effects).toEqual([]);
    expect(named.clips.some((clip) => clip.track === "fx")).toBe(true);

    const bad: Array<[string, string]> = [
      ["fx lead = wobble rate=2", "Unknown effect `wobble`"],
      ["fx lead = comp ratio=40", "`ratio` lies within 1..20"],
      ["fx lead = eq 250:-30", "±24 dB"],
      ["fx lead = delay 1/7", "is a note value"],
      ["fx lead = aw totape9 crunch=0.4", "has no parameter `crunch`"],
      ["fx lead = comp@a | sat@a", "Slot names"],
      ["fx lead = | comp", "needs a kind"],
      ["fx ghost = comp", "unknown track `ghost`"],
      ["fx lead = comp sc=nobody", "names no track"],
      ["fx lead = comp sc=lead", "cannot key its compressor from itself"],
    ];

    for (const [line, message] of bad) {
      const score = ScoreParser.parse({ text: `${EXAMPLE_SCORE}${line}\n` });

      expect(score.diagnostics.map((diagnostic) => diagnostic.message).join(" "), line).toContain(message);
    }
  });

  it("prints every whole frequency so it reads back the same", () => {
    for (let hz = 20; hz <= 20_000; hz += 7) {
      const line = `fx lead = eq ${hz}:+1`;
      const score = ScoreParser.parse({ text: `${EXAMPLE_SCORE}${line}\n` });
      const printed = ScorePrinter.print({ score });

      expect(ScoreParser.parse({ text: printed }).effects[0]?.slots[0]?.bands[0]?.hz, String(hz)).toBe(hz);
    }
  });

  it("chains the mix buses and the master, plugin effects included, without sidechains there", () => {
    const score = ScoreParser.parse({ text: `${EXAMPLE_SCORE}fx bus:drums = comp thr=-14 ratio=2 | plugin zam/glue\nfx master = eq 9k:+1:highshelf | sat drive=2\nfx bus:room = delay 1/8\n` });

    expect(score.diagnostics).toEqual([]);
    expect(score.effects.map((chain) => chain.target)).toEqual(["bus:drums", "master", "bus:room"]);
    expect(ScorePrinter.print({ score })).toContain("fx master = eq 9k:+1:highshelf | sat drive=2");
    expect(ScorePrinter.print({ score })).toContain("fx bus:drums = comp thr=-14 ratio=2 | plugin zam/glue");

    const refused = (line: string): string[] => ScoreParser.parse({ text: `${EXAMPLE_SCORE}${line}\n` }).diagnostics.map((diagnostic) => diagnostic.message);

    expect(refused("fx bus:vocals = comp")[0]).toContain("bus:<music|drums|fx|room>");
    expect(refused("fx bus:music = comp sc=bass")[0]).toContain("takes no sidechain");
  });
});
