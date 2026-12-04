import { describe, expect, it } from "vitest";

import { AudioClipWave } from "@/Views/Models/Song/Models/AudioClipWave";

describe("AudioClipWave", () => {
  it("pools the peaks into one rounded bar per step, scaled to the loudest and mirrored", () => {
    const wave = [0, 0.1, 0.05, 0.2, 0, 0, 0.1, 0];
    const bars = AudioClipWave.bars(wave, 16, 22);

    expect(bars).toHaveLength(4);
    expect(bars.map((bar) => bar.x)).toEqual([1, 5, 9, 13]);
    expect(bars[1]).toEqual({ x: 5, y: 1, width: 2, height: 20 });
    expect(bars[2]?.height).toBe(2);
    expect(bars[0]?.y).toBeCloseTo((22 - bars[0]!.height) / 2);
    expect(AudioClipWave.bars(wave, 0, 22)).toEqual([]);
    expect(AudioClipWave.bars(wave, 16, 22, 0.4)[1]?.height).toBe(10);
  });

  it("cuts a prepared clip's peaks to a piece's seconds", () => {
    const peaks = { seconds: 8, peaks: [1, 2, 3, 4, 5, 6, 7, 8] };

    expect(AudioClipWave.span(peaks, { start: 2, end: 5 })).toEqual([3, 4, 5]);
    expect(AudioClipWave.span(peaks, null)).toEqual(peaks.peaks);
  });
});
