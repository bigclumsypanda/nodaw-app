import { describe, expect, it } from "vitest";

import { NotesParser } from "@/Domain/Music/Expansion/Models/NotesParser";

describe("NotesParser", () => {
  it("rests with `r:<length>`, and a bare `.` or `r` as long as the note before it", () => {
    const parsed = NotesParser.parse("c4:1/8 . e4:1/8 r:1/4 g4:1/4 r", 16);

    expect(parsed.errors).toEqual([]);
    expect(parsed.notes.map((note) => [note.offsetTicks, note.durationTicks])).toEqual([[0, 2], [4, 2], [10, 4]]);
    expect(parsed.barTicks).toEqual([18]);
  });
});
