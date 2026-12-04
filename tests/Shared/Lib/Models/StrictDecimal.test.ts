import { describe, expect, it } from "vitest";

import { StrictDecimal } from "@/Shared/Lib/Models/StrictDecimal";

describe("StrictDecimal", () => {
  it("parses plain decimals only", () => {
    expect(StrictDecimal.parse("-1.25")).toBe(-1.25);

    for (const text of ["0x10", "1e3", "1x", ".5", "1.", "+1", "", "NaN"]) {
      expect(StrictDecimal.parse(text), text).toBeNull();
    }
  });

  it("formats every finite number as a decimal it parses back", () => {
    expect(StrictDecimal.format(0.25)).toBe("0.25");
    expect(StrictDecimal.format(-0)).toBe("0");

    for (const value of [1.453259368194267e-7, -2e-9, 5e-7, 123456789.5]) {
      const text = StrictDecimal.format(value);

      expect(text, String(value)).not.toMatch(/e/iu);
      expect(StrictDecimal.parse(text), text).not.toBeNull();
    }
  });
});
