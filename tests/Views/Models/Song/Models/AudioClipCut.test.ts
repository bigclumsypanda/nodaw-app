import { describe, expect, it } from "vitest";

import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreCommandApplier } from "@/Domain/Transactions/Models/ScoreCommandApplier";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { AudioClipCut } from "@/Views/Models/Song/Models/AudioClipCut";
import { SongBoardTrackCells } from "@/Views/Models/Song/Models/SongBoardTrackCells";
import type { SongAudioPiece } from "@/Views/Models/Song/Types/SongAudioPiece";

const HEAD = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
take T = f1 "take.mp3"
`;

function board(lines: string): { readonly score: Score; readonly pieces: readonly (SongAudioPiece | null)[] }
{
  const score = ScoreParser.parse({ text: HEAD + lines });

  return { score, pieces: SongBoardTrackCells.of(score, ExpansionEngine.expand(score), "vox").cells.map((cell) => cell.piece) };
}

function after(score: Score, commands: readonly ScoreCommand[] | null): string[]
{
  const applied = (commands ?? []).reduce((current, command) => ScoreCommandApplier.apply(current, command).score, score);

  return applied.clips.map((clip) => `${clip.section}${clip.occurrence === null ? "" : `#${clip.occurrence}`} ${Object.entries(clip.params).map(([name, value]) => `${name}=${value}`).join(" ")}`);
}

describe("AudioClipCut", () => {
  it("points at the clip's bar lines and trims the start in its own section, keeping its beat", () => {
    const { score, pieces } = board(`form A:4 B:4
track vox take=T stem=vocals role=lead
vox A audio from=1 bars=6 beat=3 fade=20
`);

    const own = pieces[0]!;

    expect(AudioClipCut.bar(own, 2.6)).toBe(2);
    expect(AudioClipCut.bar(own, 0.6)).toBeNull();
    expect(after(score, AudioClipCut.commands(score, own, 2, null))).toEqual(["A from=3 bars=4 beat=3 fade=20 at=3"]);
  });

  it("cuts only the occurrence it is in when the clip's section plays more than once", () => {
    const { score, pieces } = board(`form V:4 C:4 V:4 C:4
track vox take=T stem=vocals role=lead
vox V audio from=1 bars=8
`);

    expect(after(score, AudioClipCut.commands(score, pieces[3]!, 6, null))).toEqual(["V from=1 bars=8", "V#2 from=1 bars=6", "C#2 from=7 bars=2 at=3"]);
  });

  it("keeps the clip's transposition in a section of another key, and its beats in another meter", () => {
    const keyed = board(`section B key=E:minor
form A:4 B:4
track vox take=T stem=vocals role=lead
vox A audio from=1 bars=8
`);

    expect(AudioClipCut.commands(keyed.score, keyed.pieces[1]!, 6, -2)?.[1]).toMatchObject({ patch: { params: { from: 7, semitones: -2, at: 3 } } });

    expect(AudioClipCut.commands(keyed.score, board(`form A:4 B:4\ntrack vox take=T stem=vocals role=lead\nvox A audio from=1 bars=8\n`).pieces[1]!, 6, -2)?.[1]).not.toMatchObject({
      patch: { params: { semitones: -2 } },
    });

    const metered = board(`section B meter=3/4
form A:4 B:4
track vox take=T stem=original role=lead
vox A audio warp=off at=4 beat=4
`);

    const later = metered.pieces[1]!;

    expect(later.before).toBe(0.25);
    expect(AudioClipCut.commands(metered.score, later, 2, null)?.[1]).toMatchObject({ patch: { params: { at: 2, beat: 3 } } });
  });
});
