import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { AudioClipActions } from "@/Views/Models/Song/Models/AudioClipActions";
import { SongBoardTrackCells } from "@/Views/Models/Song/Models/SongBoardTrackCells";

const SCORE = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form A:4 B:8 C:4 B:8
take T = f1 "take.mp3"
track vox take=T stem=vocals role=lead
vox A audio from=1 bars=10 at=3 fade=20
`;

const SELECTION = { track: "vox", section: "A", occurrence: null, variant: null };

function board(text: string = SCORE): { readonly score: ReturnType<typeof ScoreParser.parse>; readonly cells: ReturnType<typeof SongBoardTrackCells.of> }
{
  const score = ScoreParser.parse({ text });

  return { score, cells: SongBoardTrackCells.of(score, ExpansionEngine.expand(score), "vox") };
}

const PARTS = [
  { section: "A", occurrence: 1, variant: null, label: "A#1", startFrame: 0, endFrame: 4 * 96_000 },
  { section: "B", occurrence: 1, variant: null, label: "B#1", startFrame: 4 * 96_000, endFrame: 12 * 96_000 },
  { section: "C", occurrence: 1, variant: null, label: "C#1", startFrame: 12 * 96_000, endFrame: 16 * 96_000 },
  { section: "B", occurrence: 2, variant: null, label: "B#2", startFrame: 16 * 96_000, endFrame: 24 * 96_000 },
];

describe("AudioClipActions", () => {
  it("splits a clip where it plays on over a later section: the rest continues as that occurrence's own clip", () => {
    const { score, cells } = board();

    const commands = AudioClipActions.split(score, cells, SELECTION, PARTS, 4 * 96_000 + 3 * 96_000);

    expect(commands).toEqual([
      { kind: "setClip", address: SELECTION, patch: { params: { bars: 5, fadein: 20 }, removeParams: ["fade"] } },
      { kind: "setClip", address: { track: "vox", section: "B", occurrence: 1, variant: null }, patch: { kind: "audio", params: { from: 6, fadeout: 20, bars: 5, at: 4 } } },
    ]);

    expect(AudioClipActions.split(score, cells, SELECTION, PARTS, 96_000)).toBeNull();
    expect(AudioClipActions.split(score, cells, SELECTION, PARTS, 13 * 96_000)).toBeNull();
    expect(AudioClipActions.spansSections(cells.cells, SELECTION)).toBe(true);
  });

  it("cuts a clip that starts on a later beat on its own bar lines", () => {
    const { score, cells } = board(SCORE.replace("at=3", "at=3 beat=3"));

    const commands = AudioClipActions.split(score, cells, SELECTION, PARTS, 4 * 96_000 + 3.4 * 96_000);

    expect(commands?.[0]).toMatchObject({ kind: "setClip", address: SELECTION, patch: { params: { bars: 5 } } });
    expect(commands?.[1]).toMatchObject({ patch: { params: { from: 6, bars: 5, at: 4, beat: 3 } } });
  });

  it("repeats a clip in the section after its end, and mutes it without removing it", () => {
    const { score, cells } = board(SCORE.replace("bars=10", "bars=2"));

    expect(AudioClipActions.duplicate(score, cells, SELECTION, null)).toEqual([
      { kind: "setClip", address: { track: "vox", section: "B", occurrence: 1, variant: null }, patch: { kind: "audio", params: { from: 1, bars: 2, fade: 20 } } },
    ]);

    expect(AudioClipActions.mute(score, SELECTION)).toEqual([{ kind: "setClip", address: SELECTION, patch: { params: { mute: "on" } } }]);

    const muted = board(SCORE.replace("fade=20", "fade=20 mute=on"));

    expect(AudioClipActions.mute(muted.score, SELECTION)).toEqual([{ kind: "setClip", address: SELECTION, patch: { removeParams: ["mute"] } }]);
  });

  it("repeats a section clip after the occurrence it was picked in", () => {
    const { score, cells } = board(`song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form V:4 C:4 X:4 V:4 C:4 Y:4
take T = f1 "take.mp3"
track vox take=T stem=vocals role=lead
vox V audio from=1 bars=8
`);

    const verse = { track: "vox", section: "V", occurrence: null, variant: null };

    expect(AudioClipActions.duplicate(score, cells, verse, 3)).toEqual([{
      kind: "setClip",
      address: { track: "vox", section: "Y", occurrence: null, variant: null },
      patch: { kind: "audio", params: { from: 1, bars: 8 } },
    }]);

    expect(AudioClipActions.duplicate(score, cells, verse, 0)?.[0]).toMatchObject({ address: { section: "X" } });
  });
});
