import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SongAutomationLanes } from "@/Views/Models/Song/Models/SongAutomationLanes";
import { SongBoardModel } from "@/Views/Models/Song/Models/SongBoardModel";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const score = ScoreParser.parse({ text: `${EXAMPLE_SCORE}\nauto lead.level A -12@1 0@5.3\nauto lead.level A#2 -6 -> 0` });
const columns = SongBoardModel.build(score, null).columns;

describe("SongAutomationLanes", () => {
  it("shows an occurrence line over the section line and places points across the cell", () => {
    const [lane] = SongAutomationLanes.lanes(score, "lead", columns);
    const first = lane?.cells[columns.findIndex((column) => column.label === "A#1")];
    const second = lane?.cells[columns.findIndex((column) => column.label === "A#2")];

    expect(first?.dots.map((dot) => [dot.x, Math.round(dot.y * 1000) / 1000])).toEqual([[0, 0.667], [0.5625, 0.833]]);
    expect(second?.line?.occurrence).toBe(2);
  });

  it("snaps a dragged point to beats and the value to the target's step", () => {
    const [lane] = SongAutomationLanes.lanes(score, "lead", columns);
    const line = lane?.cells[columns.findIndex((column) => column.label === "A#1")]?.line;

    expect(line).not.toBeNull();

    const commands = SongAutomationLanes.movePoint(score, line!, 1, { x: 0.26, y: 0.5, bars: 8 });

    expect(commands).toMatchObject([{ kind: "setAutomation", lane: { points: [{ bar: 1, beat: 1, value: -12 }, { bar: 3, beat: 1, value: -24 }] } }]);
  });
});
