import { describe, expect, it } from "vitest";

import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { EMPTY_SONG_SELECTION } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import { SongSelectionChanges } from "@/Views/Models/Song/Models/SongSelectionChanges";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

const firstA = { section: "A", occurrence: 1, variant: null };
const secondA = { section: "A", occurrence: 2, variant: null };
const padTemplate = { track: "pad", section: "A", occurrence: null, variant: null };

describe("SongSelectionChanges", () => {
  it("releases a track or cell on the second click and leaves the selected sections alone", () => {
    const sections: SongSelection = { ...EMPTY_SONG_SELECTION, part: firstA, parts: [firstA, secondA] };
    const withTrack = SongSelectionChanges.toggleTrack(EMPTY_SONG_SELECTION, "pad");
    const withCell = SongSelectionChanges.toggleCell(sections, padTemplate);

    expect(withTrack.track).toBe("pad");
    expect(SongSelectionChanges.toggleTrack(withTrack, "pad")).toEqual(EMPTY_SONG_SELECTION);
    expect(withCell).toEqual({ ...sections, track: "pad", cell: padTemplate });
    expect(SongSelectionChanges.toggleCell(withCell, padTemplate)).toEqual(sections);
  });

  it("drops one section per chip and moves the anchor to the sections left", () => {
    const selection: SongSelection = { ...EMPTY_SONG_SELECTION, track: "pad", part: secondA, parts: [firstA, secondA] };
    const withoutSecond = SongSelectionChanges.withoutChip(selection, { id: "part:A#2", kind: "part", label: "A#2" });

    expect(withoutSecond).toEqual({ ...selection, part: firstA, parts: [firstA] });
    expect(SongSelectionChanges.withoutChip(withoutSecond, { id: "part:A#1", kind: "part", label: "A#1" })).toEqual({ ...selection, part: null, parts: [] });
    expect(SongSelectionChanges.withoutChip(selection, { id: "track:pad", kind: "track", label: "pad" })).toEqual({ ...selection, track: null });
  });

  it("drops a track or sections the score no longer has and keeps a valid selection as is", () => {
    const score = ScoreParser.parse({ text: EXAMPLE_SCORE });
    const third = { section: "A", occurrence: 3, variant: null };
    const valid: SongSelection = { ...EMPTY_SONG_SELECTION, track: "drums/intense", part: secondA, parts: [secondA] };
    const stale: SongSelection = { ...EMPTY_SONG_SELECTION, track: "ghost", part: third, parts: [secondA, third] };

    expect(SongSelectionChanges.withinScore(valid, score)).toBe(valid);
    expect(SongSelectionChanges.withinScore(stale, score)).toEqual({ ...EMPTY_SONG_SELECTION, part: secondA, parts: [secondA] });
  });
});
