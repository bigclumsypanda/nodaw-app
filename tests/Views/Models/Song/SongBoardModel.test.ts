import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { SONG_BOARD_MAX_NOTES_PER_CELL } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { SongBoardModel } from "@/Views/Models/Song/Models/SongBoardModel";

describe("SongBoardModel", () => {
  it("draws a dense clip over its whole cell, not only its first notes", () => {
    const sixteenths = Array.from({ length: 16 }, (_, index) => ["C4", "E4", "G4", "B4"][index % 4]).map((note) => `${note}:1/16`).join(" ");
    const bar = `${sixteenths} | `;
    const text = `song tempo=120 key=C:major meter=4/4\nform A:8\nchords A: I\ntrack keys sound=synth/e-piano role=keys\nkeys A notes "${bar.repeat(8).trimEnd().replace(/\|$/u, "").trim()}"\n`;
    const parsed = ScoreParser.parse({ text });
    const notes = SongBoardModel.build(parsed, ExpansionEngine.expand(parsed)).groups[0]?.rows[0]?.cells[0]?.notes ?? [];

    expect(notes.length).toBeLessThanOrEqual(SONG_BOARD_MAX_NOTES_PER_CELL);
    expect(Math.max(...notes.map((note) => note.start))).toBeGreaterThan(0.9);
  });
});
