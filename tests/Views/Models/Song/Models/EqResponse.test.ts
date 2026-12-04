import { describe, expect, it } from "vitest";

import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import { EqResponse } from "@/Views/Models/Song/Models/EqResponse";

function eq(fields: Partial<FxSlotDef>): FxSlotDef
{
  return { kind: "eq", name: null, bypass: false, arg: null, bands: [], flags: [], params: {}, words: {}, ...fields };
}

describe("EqResponse", () => {
  it("draws a bell's gain at its center, shelves beyond their corner and cuts below or above them", () => {
    const bell = eq({ bands: [{ hz: 1000, gainDb: 6, q: 1, shape: "bell" }] });
    const shelf = eq({ bands: [{ hz: 8000, gainDb: 4, q: 0.71, shape: "highshelf" }] });
    const cuts = eq({ params: { hp: 200, lp: 5000 } });

    expect(EqResponse.gainDb(bell, 1000)).toBeCloseTo(6, 1);
    expect(Math.abs(EqResponse.gainDb(bell, 100))).toBeLessThan(0.5);
    expect(EqResponse.gainDb(shelf, 18_000)).toBeCloseTo(4, 0);
    expect(EqResponse.gainDb(cuts, 50)).toBeLessThan(-20);
    expect(EqResponse.gainDb(cuts, 20_000)).toBeLessThan(-20);
    expect(Math.abs(EqResponse.gainDb(cuts, 1000))).toBeLessThan(0.5);
  });

  it("maps frequency and gain to the editor and back", () => {
    expect(EqResponse.hzAt(EqResponse.x(1234))).toBeCloseTo(1234, 3);
    expect(EqResponse.dbAt(EqResponse.y(-7.5))).toBeCloseTo(-7.5, 6);
    expect(EqResponse.path(eq({})).startsWith("M0.0,")).toBe(true);
  });
});
