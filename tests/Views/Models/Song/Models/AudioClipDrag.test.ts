import { describe, expect, it } from "vitest";

import type { AudioClipDragLimits } from "@/Views/Models/Song/Interfaces/AudioClipDragLimits";
import { AudioClipDrag } from "@/Views/Models/Song/Models/AudioClipDrag";
import type { SongAudioClip } from "@/Views/Models/Song/Types/SongAudioClip";

const CLIP: SongAudioClip = {
  file: "f1",
  take: { take: "B", stem: "vocals" },
  from: 9,
  bars: 4,
  offset: null,
  songBars: 4,
  at: 3,
  beat: 1,
  beats: 4,
  gain: 0,
  fadeIn: 10,
  fadeOut: 10,
  muted: false,
  sectionBars: 8,
  placed: null,
};

function limits(audio: Partial<SongAudioClip> = {}, takeBars: number | null = 16): AudioClipDragLimits
{
  const clip = { ...CLIP, ...audio };

  return { audio: clip, takeBars, barSeconds: 2, length: clip.offset === null ? clip.bars : (clip.songBars ?? 8), snap: "bar" };
}

describe("AudioClipDrag", () => {
  it("trims a clip's start keeping the audio under the bars that stay, inside its section and its take", () => {
    expect(AudioClipDrag.clamp("trimStart", 2, limits())).toBe(2);
    expect(AudioClipDrag.params("trimStart", 2, limits())).toEqual({ params: { at: 5, from: 11, bars: 2 }, remove: [] });
    expect(AudioClipDrag.clamp("trimStart", 9, limits())).toBe(3);
    expect(AudioClipDrag.clamp("trimStart", -9, limits())).toBe(-2);
    const asIs = limits({ offset: 3, from: 1, songBars: 6 });

    expect(AudioClipDrag.clamp("trimStart", -2, asIs)).toBe(-1);
    expect(AudioClipDrag.params("trimStart", -1, asIs)).toEqual({ params: { at: 2, offset: 1, bars: 7 }, remove: [] });
  });

  it("slips the take's bars under the clip within the take, and a file's seconds within the file", () => {
    expect(AudioClipDrag.params("slip", 2, limits())).toEqual({ params: { from: 7 }, remove: [] });
    expect(AudioClipDrag.clamp("slip", 20, limits())).toBe(8);
    expect(AudioClipDrag.clamp("slip", -20, limits())).toBe(-4);
    expect(AudioClipDrag.params("slip", -1, limits({ offset: 3, songBars: null }))).toEqual({ params: { offset: 5 }, remove: [] });
    expect(AudioClipDrag.clamp("slip", 1, { ...limits({ offset: 3 }), barSeconds: null })).toBe(0);
  });

  it("moves a clip by whole bars keeping its beat, or by beats onto any beat of its section", () => {
    const onBeat = limits({ beat: 2 });

    expect(AudioClipDrag.clamp("move", 4 * 9, onBeat)).toBe(4 * 5);
    expect(AudioClipDrag.params("move", 8, onBeat)).toEqual({ params: { at: 5, beat: 2 }, remove: [] });
    expect(AudioClipDrag.params("move", -1, { ...onBeat, snap: "beat" })).toEqual({ params: { at: 3 }, remove: ["beat"] });
    expect(AudioClipDrag.clamp("move", -40, { ...onBeat, snap: "beat" })).toBe(-9);
  });

  it("draws fades and sets gain in the score's ranges, rounded, and writes nothing unchanged", () => {
    expect(AudioClipDrag.clamp("fadeIn", 1_234, limits())).toBe(1_235);
    expect(AudioClipDrag.clamp("fadeOut", 9_000, limits())).toBe(2_000);
    expect(AudioClipDrag.params("fadeOut", 400, limits())).toEqual({ params: { fadeout: 400 }, remove: [] });
    expect(AudioClipDrag.params("fadeIn", 10, limits())).toBeNull();
    expect(AudioClipDrag.clamp("gain", 3.3, limits())).toBe(3.5);
    expect(AudioClipDrag.clamp("gain", -40, limits())).toBe(-24);
    expect(AudioClipDrag.params("gain", 0, limits({ gain: -3 }))).toEqual({ params: {}, remove: ["gain"] });
    expect(AudioClipDrag.params("move", 0, limits())).toBeNull();
  });
});
