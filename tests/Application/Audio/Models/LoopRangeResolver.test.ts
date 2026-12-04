import { describe, expect, it } from "vitest";

import { LoopRangeResolver } from "@/Application/Audio/Models/LoopRangeResolver";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function performed(text: string)
{
  const score = ScoreParser.parse({ text });

  return { score, performed: ExpansionEngine.expand(score) };
}

describe("LoopRangeResolver", () => {
  it("resolves occurrence- and variant-aware loop ranges from the form", () => {
    const { score, performed: events } = performed(EXAMPLE_SCORE);
    const a1 = LoopRangeResolver.resolve(score, events, { section: "A", occurrence: 1 });
    const a2 = LoopRangeResolver.resolve(score, events, { section: "A", occurrence: 2 });
    const calm = LoopRangeResolver.resolve(score, events, { section: "B", variant: "calm" });

    expect(a1).not.toBeNull();
    expect(a2).not.toBeNull();
    expect(calm).not.toBeNull();

    const framesAtBar = (bars: number): number => Math.round(bars * 3_840 * (60 / 92) / 960 * 48_000);
    expect(a1?.startFrame).toBe(framesAtBar(4));
    expect(a1?.endFrame).toBe(framesAtBar(12));
    expect(a2?.startFrame).toBe(framesAtBar(20));
    expect(a2?.endFrame).toBe(framesAtBar(28));
    expect(calm?.startFrame).toBe(framesAtBar(28));
    expect(calm?.endFrame).toBe(framesAtBar(36));
  });

  it("returns null for unknown sections", () => {
    const { score, performed: events } = performed(EXAMPLE_SCORE);

    expect(LoopRangeResolver.resolve(score, events, { section: "ZZ" })).toBeNull();
  });
});
