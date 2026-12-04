import { describe, expect, it } from "vitest";

import { AudioClipNormalize } from "@/Views/Models/Song/Models/AudioClipNormalize";

describe("AudioClipNormalize", () => {
  it("brings the loudest peak just under -1 dBFS in half-dB steps, inside the gain range", () => {
    expect(AudioClipNormalize.gain([0.1, Math.pow(10, -12 / 20), 0.05])).toBe(11);
    expect(AudioClipNormalize.gain([1])).toBe(-1);
    expect(AudioClipNormalize.gain([0.0001])).toBe(12);
    expect(AudioClipNormalize.gain([0, 0])).toBeNull();
  });
});
