import { describe, expect, it } from "vitest";

import { AudioClipPieceLayout } from "@/Views/Models/Song/Models/AudioClipPieceLayout";

const BASE = { value: 0, start: 2, bars: 4, barPixels: 20, inset: { left: 2, right: 2 }, waveInset: { left: 4, right: 4 } };

describe("AudioClipPieceLayout", () => {
  it("keeps the audio where it plays while the start is trimmed, and leaves the ghost of the piece", () => {
    const trimmed = AudioClipPieceLayout.of({ ...BASE, mode: "trimStart", value: 1, begin: 3, shown: 3 });

    expect(trimmed.original).toEqual({ left: 42, width: 76 });
    expect(trimmed.box).toEqual({ left: 62, width: 56 });
    expect(trimmed.wave).toEqual({ left: -16, width: 68, right: "auto" });
    expect(trimmed.anchor).toBe(62);
    expect(trimmed.ghost).toBe(true);
  });

  it("shows a stretch past the audio drawn so far, and leaves the piece alone without a drag", () => {
    const stretched = AudioClipPieceLayout.of({ ...BASE, mode: "resize", value: 2, begin: 2, shown: 6 });

    expect(stretched.extension).toEqual({ left: 76, width: 40 });
    expect(stretched.anchor).toBe(42 + 116);

    const still = AudioClipPieceLayout.of({ ...BASE, mode: null, begin: 2, shown: 4 });

    expect(still.wave).toBeUndefined();
    expect(still.extension).toBeNull();
    expect(still.ghost).toBe(false);
  });
});
