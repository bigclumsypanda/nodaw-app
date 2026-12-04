import { describe, expect, it } from "vitest";

import { TempoMapBuilder } from "@/Application/Audio/Models/TempoMapBuilder";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";

function map(header: string)
{
  const score = ScoreParser.parse({ text: `${header}\nform A:2 B:2\nchords A: I\nchords B: I\ntrack keys sound=synth/warm-pad role=keys\nkeys A chord "1 . 1 ."\n` });

  return TempoMapBuilder.build(score, ExpansionEngine.expand(score)).map;
}

describe("TempoMapBuilder", () => {
  it("carries the song's meter for plugins when it is not 4/4, and leaves a 4/4 song's map as it was", () => {
    expect(map("song tempo=120 key=C:major meter=4/4 seed=1 gen=1").meters).toBeUndefined();
    expect(map("song tempo=120 key=C:major meter=6/8 seed=1 gen=1").meters).toEqual([{ frame: 0, numerator: 6, denominator: 8 }]);
  });
});
