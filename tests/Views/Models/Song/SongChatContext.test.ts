import { describe, expect, it } from "vitest";

import { SongChatContext } from "@/Views/Models/Song/Models/SongChatContext";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const EMPTY_SELECTION: SongSelection = { part: null, track: null, cell: null, previewVariant: null, parts: [] };

describe("SongChatContext", () => {
  it("builds mention items from tracks, sections, form occurrences and the project's songs", () => {
    const mentions = SongChatContext.mentions(EXAMPLE_SCORE, [{ id: "s1", name: "Menu" }, { id: "s2", name: "Battle" }]);

    expect(mentions).toContainEqual({ type: "track", id: "pad", label: "pad", description: "synth/warm-pad" });
    expect(mentions).toContainEqual({ type: "section", id: "intro", label: "intro" });
    expect(mentions).toContainEqual({ type: "occurrence", id: "A#1", label: "A#1", description: "8 bars" });
    expect(mentions).toContainEqual({ type: "occurrence", id: "A#2", label: "A#2", description: "8 bars" });
    expect(mentions).toContainEqual({ type: "occurrence", id: "B#1/calm", label: "B#1/calm", description: "8 bars" });
    expect(mentions).toContainEqual({ type: "song", id: "s2", label: "Battle", description: "s2" });

    const keys = mentions.map((item) => `${item.type}:${item.id}`);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it("renders the selected track and every selected section as focus chips", () => {
    const calm = { section: "B", occurrence: 1, variant: "calm" };
    const secondA = { section: "A", occurrence: 2, variant: null };
    const selection: SongSelection = { ...EMPTY_SELECTION, track: "pad", part: calm, parts: [calm, secondA] };

    expect(SongChatContext.chips(selection)).toEqual([
      { id: "track:pad", kind: "track", label: "pad" },
      { id: "part:B#1/calm", kind: "part", label: "calm" },
      { id: "part:A#2", kind: "part", label: "A#2" },
    ]);
  });

  it("labels an unvaried occurrence by its canonical address", () => {
    const secondA = { section: "A", occurrence: 2, variant: null };
    const selection: SongSelection = { ...EMPTY_SELECTION, part: secondA, parts: [secondA] };

    expect(SongChatContext.chips(selection)).toEqual([{ id: "part:A#2", kind: "part", label: "A#2" }]);
  });

  it("maps the selection onto the turn focus and returns null when empty", () => {
    const secondA = { section: "A", occurrence: 2, variant: null };
    const selection: SongSelection = { ...EMPTY_SELECTION, track: "bass", part: secondA, parts: [{ section: "intro", occurrence: 1, variant: null }, secondA] };

    expect(SongChatContext.focus(selection)).toEqual({ track: "bass", section: "A", occurrence: 2, variant: null, sections: ["intro#1", "A#2"] });
    expect(SongChatContext.focus(EMPTY_SELECTION)).toBeNull();
  });
});
