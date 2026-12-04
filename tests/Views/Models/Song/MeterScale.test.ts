import { describe, expect, it } from "vitest";

import { MeterScale } from "@/Views/Models/Song/Models/MeterScale";

describe("MeterScale", () => {
  it("shows peaks on a -60..+6 dB scale", () => {
    expect(MeterScale.fraction(0)).toBe(0);
    expect(MeterScale.fraction(0.0001)).toBe(0);
    expect(MeterScale.fraction(0.1)).toBeCloseTo(40 / 66);
    expect(MeterScale.fraction(1)).toBeCloseTo(60 / 66);
    expect(MeterScale.fraction(2)).toBe(1);
    expect(MeterScale.fraction(10)).toBe(1);
  });
});
