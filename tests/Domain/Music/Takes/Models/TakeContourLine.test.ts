import { describe, expect, it } from "vitest";

import { TakeContourLine } from "@/Domain/Music/Takes/Models/TakeContourLine";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const TAKE = SyntheticTake.analysis({
  tempo: 120,
  tonic: 0,
  mode: "major",
  sections: [
    { bars: 4, chords: ["0:maj"], timbre: 1, loudness: -14, lyrics: "low", melody: [0] },
    { bars: 4, chords: ["0:maj"], timbre: 1, loudness: -14, lyrics: null },
    { bars: 4, chords: ["7:maj"], timbre: 1, loudness: -14, lyrics: "high", melody: [7] },
  ],
});

describe("TakeContourLine", () => {
  it("breaks the line where the voice rests and draws a higher phrase higher", () => {
    const segments = TakeContourLine.segments(TAKE, { start: 0, end: 24 }, (seconds) => seconds);

    expect(segments).toHaveLength(2);
    expect(segments[0]?.[0]?.x).toBeCloseTo(0.25 / 24, 3);
    expect(segments[1]?.[0]?.y).toBeLessThan(segments[0]?.[0]?.y ?? 0);
  });

  it("places beats through the given map and leaves out those it does not play", () => {
    const segments = TakeContourLine.segments(TAKE, { start: 0, end: 8 }, (seconds) => (seconds < 16 ? null : seconds - 16));

    expect(segments).toHaveLength(1);
    expect(segments[0]).toHaveLength(16);
    expect(segments[0]?.[0]?.x).toBeCloseTo(0.25 / 8, 3);
  });
});
