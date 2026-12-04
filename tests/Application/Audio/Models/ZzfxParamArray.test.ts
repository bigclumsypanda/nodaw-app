import { describe, expect, it } from "vitest";

import { DEFAULT_ZZFX } from "@/Application/Audio/Config/ZzfxDefaults";
import { ZzfxParamArray } from "@/Application/Audio/Models/ZzfxParamArray";

describe("ZzfxParamArray", () => {
  it("round-trips the canonical 20-number array", () => {
    const params = ZzfxParamArray.toParams(DEFAULT_ZZFX);

    expect(ZzfxParamArray.toArray(params)).toEqual([...DEFAULT_ZZFX]);
    expect(params.volume).toBe(1);
    expect(params.frequency).toBe(220);
    expect(params.shapeCurve).toBe(1.5);
    expect(params.sustainVolume).toBe(1);
    expect(params.tremolo).toBe(0);
  });

  it("rejects arrays that are not exactly 20 finite numbers", () => {
    expect(() => ZzfxParamArray.toParams(DEFAULT_ZZFX.slice(0, 19))).toThrow("must hold exactly 20 numbers, got 19");
    expect(() => ZzfxParamArray.toParams([...DEFAULT_ZZFX, 1])).toThrow("must hold exactly 20 numbers, got 21");

    const notANumber = DEFAULT_ZZFX.map((value, index) => (index === 2 ? Number.NaN : value));
    const infinite = DEFAULT_ZZFX.map((value, index) => (index === 5 ? Number.POSITIVE_INFINITY : value));

    expect(() => ZzfxParamArray.toParams(notANumber)).toThrow("value at index 2 must be a finite number");
    expect(() => ZzfxParamArray.toParams(infinite)).toThrow("value at index 5 must be a finite number");
  });

  it("rejects a non-finite field on export", () => {
    const params = ZzfxParamArray.toParams(DEFAULT_ZZFX);

    expect(() => ZzfxParamArray.toArray({ ...params, frequency: Number.NaN })).toThrow("zzfx field `frequency` must be a finite number");
  });
});
