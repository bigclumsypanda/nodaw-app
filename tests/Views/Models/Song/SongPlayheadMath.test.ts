import { describe, expect, it } from "vitest";

import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import { SongPlayheadMath } from "@/Views/Models/Song/Models/SongPlayheadMath";

function part(startFrame: number, endFrame: number): PlaybackFormPart
{
  return { section: "A", occurrence: 1, variant: null, label: "A", startFrame, endFrame };
}

const PARTS = [part(0, 1_000), part(1_000, 1_500)];
const WIDTHS = [100, 84];

describe("SongPlayheadMath", () => {
  it("maps frames to x and back column by column", () => {
    expect(SongPlayheadMath.toX(1_250, PARTS, WIDTHS)).toBe(142);
    expect(SongPlayheadMath.toFrame(142, PARTS, WIDTHS)).toBe(1_250);
  });

  it("clamps to the form at both ends and gives up without columns", () => {
    expect(SongPlayheadMath.toFrame(-20, PARTS, WIDTHS)).toBe(0);
    expect(SongPlayheadMath.toFrame(500, PARTS, WIDTHS)).toBe(1_500);
    expect(SongPlayheadMath.toX(9_000, PARTS, WIDTHS)).toBe(184);
    expect(SongPlayheadMath.toFrame(10, [], [])).toBeNull();
  });
});
