import { describe, expect, it } from "vitest";

import { SongBoardNotePath } from "@/Views/Models/Song/Models/SongBoardNotePath";

describe("SongBoardNotePath", () => {
  it("draws each note as a capped stroke inside its span and a short note as a dot", () => {
    const path = SongBoardNotePath.build([{ start: 0, length: 0.5, pitch: 0 }, { start: 0.9, length: 0.001, pitch: 1 }], 100);
    const height = SongBoardNotePath.HEIGHT;

    expect(path).toBe(`M1.5 ${Math.round((height * 0.9 - 1.5) * 10) / 10}H48.5M91.5 ${Math.round((height * 0.18 - 1.5) * 10) / 10}H91.5`);
  });
});
