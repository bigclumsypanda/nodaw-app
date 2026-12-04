import { describe, expect, it } from "vitest";

import { MiniNotation } from "@/Domain/Music/Expansion/Models/MiniNotation";

describe("MiniNotation", () => {
  it("reads ^ _ ~ as staccato, tenuto and a slur, also through subdivisions", () => {
    const steps = MiniNotation.parse("1^ 2_ 3~ [4 5]^", { barIndex: 0 }).bars[0]?.steps ?? [];

    expect(steps.map((step) => [step.token, step.articulation, step.slur])).toEqual([
      ["1", "staccato", false],
      ["2", "tenuto", false],
      ["3", null, true],
      ["4", "staccato", false],
      ["5", "staccato", false],
    ]);
  });

  it("reads = and == as a drum flam and drag, also through repeats", () => {
    const steps = MiniNotation.parse("s= s==! [s s]=", { barIndex: 0 }).bars[0]?.steps ?? [];

    expect(steps.map((step) => [step.token, step.ornament, step.accent])).toEqual([
      ["s", "flam", false],
      ["s", "drag", true],
      ["s", "flam", false],
      ["s", "flam", false],
    ]);
  });

  it("divides one bar into equal top-level steps", () => {
    const parsed = MiniNotation.parse("k . s", { barIndex: 0 });

    expect(parsed.errors).toEqual([]);
    expect(parsed.bars[0]?.steps.map((s) => [s.token, s.offset])).toEqual([["k", 0], [".", 1 / 3], ["s", 2 / 3]]);
  });

  it("splits | into one bar per segment", () => {
    const parsed = MiniNotation.parse("k | s", { barIndex: 0 });

    expect(parsed.bars).toHaveLength(2);
  });

  it("subdivides [a b] within one step", () => {
    const parsed = MiniNotation.parse("[k s] .", { barIndex: 0 });
    const steps = parsed.bars[0]?.steps ?? [];

    expect(steps.map((s) => [s.token, s.offset, s.length])).toEqual([["k", 0, 0.25], ["s", 0.25, 0.25], [".", 0.5, 0.5]]);
  });

  it("repeats with *n and distributes (k,n) hits", () => {
    const repeated = MiniNotation.parse("x*4", { barIndex: 0 });

    expect(repeated.bars[0]?.steps).toHaveLength(4);

    const euclid = MiniNotation.parse("k(2,4)", { barIndex: 0 });

    expect(euclid.bars[0]?.steps.map((s) => s.token)).toEqual(["k", ".", "k", "."]);
  });

  it("alternates <a b> per bar and marks ? and !", () => {
    expect(MiniNotation.parse("<1 3>", { barIndex: 0 }).bars[0]?.steps[0]?.token).toBe("1");
    expect(MiniNotation.parse("<1 3>", { barIndex: 1 }).bars[0]?.steps[0]?.token).toBe("3");

    const marked = MiniNotation.parse("x? y!", { barIndex: 0 });
    expect(marked.bars[0]?.steps[0]).toMatchObject({ chance: true, accent: false });
    expect(marked.bars[0]?.steps[1]).toMatchObject({ chance: false, accent: true });
  });

  it("bounds repeats and rejects bare operators", () => {
    expect(MiniNotation.parse("x*100", { barIndex: 0 }).errors.length).toBeGreaterThan(0);
    expect(MiniNotation.parse("(2,4)", { barIndex: 0 }).errors.length).toBeGreaterThan(0);
  });
});
