import { describe, expect, it } from "vitest";

import { EMPTY_SONG_SELECTION } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import { SongPartSelectionModel } from "@/Views/Models/Song/Models/SongPartSelectionModel";
import type { SongPartRef } from "@/Views/Models/Song/Types/SongSelection";

const ref = (section: string, occurrence: number): SongPartRef => ({ section, occurrence, variant: null });
const [intro, a1, b1, a2] = [ref("intro", 1), ref("A", 1), ref("B", 1), ref("A", 2)] as const;
const form = [intro, a1, b1, a2];

describe("SongPartSelectionModel", () => {
  it("selects one section on a click and releases it on a second click", () => {
    const one = SongPartSelectionModel.click(EMPTY_SONG_SELECTION, b1, "single", form);

    expect(one).toEqual({ ...EMPTY_SONG_SELECTION, part: b1, parts: [b1] });
    expect(SongPartSelectionModel.click(one, b1, "single", form)).toEqual(EMPTY_SONG_SELECTION);
    expect(SongPartSelectionModel.click({ ...one, parts: [a1, b1] }, b1, "single", form).parts).toEqual([b1]);
  });

  it("selects the range from the anchor on Shift, keeping the anchor for the next Shift click", () => {
    const anchored = SongPartSelectionModel.click(EMPTY_SONG_SELECTION, a1, "single", form);
    const forward = SongPartSelectionModel.click(anchored, a2, "range", form);

    expect(forward).toEqual({ ...EMPTY_SONG_SELECTION, part: a1, parts: [a1, b1, a2] });
    expect(SongPartSelectionModel.click(forward, intro, "range", form).parts).toEqual([intro, a1]);
  });

  it("adds and removes single sections on Ctrl in form order, the loop spanning first to last", () => {
    const added = SongPartSelectionModel.click(SongPartSelectionModel.click(EMPTY_SONG_SELECTION, a2, "single", form), intro, "toggle", form);
    const parts = form.map((part, index) => ({ ...part, label: `${part.section}#${part.occurrence}`, startFrame: index * 10, endFrame: index * 10 + 10 }));

    expect(added).toEqual({ ...EMPTY_SONG_SELECTION, part: intro, parts: [intro, a2] });
    expect(SongPartSelectionModel.click(added, intro, "toggle", form)).toEqual({ ...EMPTY_SONG_SELECTION, part: a2, parts: [a2] });
    expect(SongPartSelectionModel.span(added.parts, parts)).toEqual({ first: parts[0], last: parts[3] });
  });

  it("reads the mode from the click's modifier keys", () => {
    expect(SongPartSelectionModel.modeOf({ shiftKey: false, ctrlKey: false, metaKey: false })).toBe("single");
    expect(SongPartSelectionModel.modeOf({ shiftKey: true, ctrlKey: true, metaKey: false })).toBe("range");
    expect(SongPartSelectionModel.modeOf({ shiftKey: false, ctrlKey: false, metaKey: true })).toBe("toggle");
  });
});
