import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ClipDrumGridModel } from "@/Views/Models/Song/Models/ClipDrumGridModel";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

describe("ClipDrumGridModel", () => {
  it("reads a drums clip into lane and step cells", () => {
    const parsed = ScoreParser.parse({ text: EXAMPLE_SCORE });
    const grid = ClipDrumGridModel.build(parsed, { track: "drums", section: "A", occurrence: null, variant: null });

    expect(grid.supported).toBe(true);
    expect(grid.stepsPerBar).toBe(16);
    expect(grid.bars).toHaveLength(1);
    expect(grid.bars[0]?.cells.get("k:0")).toEqual({ accent: false, chance: false, ornament: null });
    expect(grid.bars[0]?.cells.get("s:4")).toEqual({ accent: false, chance: false, ornament: null });
    expect(grid.bars[0]?.cells.get("k:1")).toBeUndefined();
  });

  it("cycles a step add → accent → remove and keeps other bars untouched", () => {
    const added = ClipDrumGridModel.toggle({ pattern: "k . . . s . . .", barIndex: 0, lane: "k", step: 1, stepsPerBar: 8, lanes: ["k", "s"] });

    expect(added).toBe("k k . . s . . .");

    const accented = ClipDrumGridModel.toggle({ pattern: added, barIndex: 0, lane: "k", step: 1, stepsPerBar: 8, lanes: ["k", "s"] });

    expect(accented).toBe("k k! . . s . . .");
    expect(ClipDrumGridModel.toggle({ pattern: accented, barIndex: 0, lane: "k", step: 1, stepsPerBar: 8, lanes: ["k", "s"] })).toBe("k . . . s . . .");

    const secondBar = ClipDrumGridModel.toggle({ pattern: "k . . . | s . . .", barIndex: 1, lane: "k", step: 1, stepsPerBar: 4, lanes: ["k", "s"] });

    expect(secondBar).toBe("k . . . | s k . .");
  });

  it("keeps flams and drags when a bar is rewritten and shows the kit's lanes as rows", () => {
    const toggled = ClipDrumGridModel.toggle({ pattern: "k . s= . k . s== .", barIndex: 0, lane: "k", step: 1, stepsPerBar: 8, lanes: ["k", "s"] });
    const parsed = ScoreParser.parse({ text: EXAMPLE_SCORE });
    const grid = ClipDrumGridModel.build(parsed, { track: "drums", section: "A", occurrence: null, variant: null }, ["s", "k", "c", "t1"]);

    expect(toggled).toBe("k k s= . k . s== .");
    expect(grid.lanes.slice(0, 4)).toEqual(["k", "s", "c", "t1"]);
  });

  it("refuses a step grid for a non-drums clip", () => {
    const parsed = ScoreParser.parse({ text: EXAMPLE_SCORE });
    const grid = ClipDrumGridModel.build(parsed, { track: "lead", section: "B", occurrence: null, variant: null });

    expect(grid.supported).toBe(false);
    expect(grid.error).toBeNull();
  });
});
