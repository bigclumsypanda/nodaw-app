import { describe, expect, it } from "vitest";

import { ChordResolver } from "@/Domain/Music/Theory/Models/ChordResolver";
import { DegreeResolver } from "@/Domain/Music/Theory/Models/DegreeResolver";

describe("DegreeResolver", () => {
  it.each([
    { token: "3", midi: 65, note: "D dorian degree 3 is F" },
    { token: "6", midi: 71, note: "D dorian degree 6 is B" },
    { token: "7", midi: 72, note: "D dorian degree 7 is C" },
    { token: "1'", midi: 74, note: "canonical octave of D is D5" },
    { token: "8", midi: 74, note: "8 is an alias of 1'" },
    { token: "b7", midi: 71, note: "altered mode tone" },
  ])("$note", ({ token, midi }) => {
    const ref = DegreeResolver.parseToken(token);

    expect(ref?.space).toBe("degree");

    const resolved = DegreeResolver.resolveDegree(ref as Extract<NonNullable<typeof ref>, { space: "degree" }>, 2, "dorian", false);

    expect(resolved).toEqual({ ok: true, midi });
  });

  it("resolves major-relative degrees with degrees=major", () => {
    const ref = DegreeResolver.parseToken("3");
    const resolved = DegreeResolver.resolveDegree(ref as Extract<NonNullable<typeof ref>, { space: "degree" }>, 2, "dorian", true);

    expect(resolved).toEqual({ ok: true, midi: 66 });
  });

  it("resolves chord tones against the canonical composition", () => {
    const resolved = ChordResolver.resolveSymbol("Dm");
    const composition = ChordResolver.compose(resolved ?? { rootPc: 0, intervals: [], bassPc: null });

    expect(composition.tones).toEqual([50, 53, 57]);

    for (const [token, midi] of [["c1", 50], ["c2", 53], ["c3", 57], ["c4", 62]] as const) {
      const ref = DegreeResolver.parseToken(token);

      expect(DegreeResolver.resolveChordTone(ref as Extract<NonNullable<typeof ref>, { space: "chordTone" }>, composition)).toEqual({ ok: true, midi });
    }
  });

  it("resolves absolute notes directly", () => {
    expect(DegreeResolver.parseToken("d4")).toEqual({ space: "absolute", midi: 62 });
    expect(DegreeResolver.parseToken("bb2")).toEqual({ space: "absolute", midi: 46 });
  });

  it("leaves the reserved space and unknown tokens unresolved", () => {
    expect(DegreeResolver.parseToken("r3")).toBeNull();
    expect(DegreeResolver.parseToken("hello")).toBeNull();
  });
});
