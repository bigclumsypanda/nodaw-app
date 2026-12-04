import { ClipLines } from "@/Domain/Music/Score/Models/ClipLines";
import type { ClipLine, Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreClipAddress } from "@/Domain/Transactions/Types/ScoreCommand";

import type { ClipSelection } from "../Types/ClipSelection";
import type { SongBoardColumn } from "../Types/SongBoardColumn";

export class AudioClipOccurrence
{
  static clip(score: Score, selection: ClipSelection): ClipLine | null
  {
    const here = score.clips.filter((clip) => clip.kind === "audio" && clip.track === selection.track && clip.section === selection.section && clip.occurrence === selection.occurrence);

    return ClipLines.last(here, (clip) => clip.variant === selection.variant) ?? ClipLines.last(here, (clip) => clip.variant === null) ?? null;
  }

  static address(score: Score, track: string, column: SongBoardColumn): ScoreClipAddress
  {
    return { track, section: column.section, occurrence: AudioClipOccurrence.repeated(score, column.section) ? column.occurrence : null, variant: null };
  }

  static own(score: Score, selection: ClipSelection, column: SongBoardColumn): ClipSelection
  {
    if (selection.occurrence !== null || !AudioClipOccurrence.repeated(score, selection.section)) {
      return selection;
    }

    return { ...selection, occurrence: column.occurrence, variant: null };
  }

  private static repeated(score: Score, section: string): boolean
  {
    return score.form.filter((entry) => entry.section === section).length > 1;
  }
}
