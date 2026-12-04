import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import type { SongBoardCell } from "../Types/SongBoardCell";
import type { SongBoardColumn } from "../Types/SongBoardColumn";
import { SongBoardAudioCarry } from "./SongBoardAudioCarry";
import { SongBoardCellModel } from "./SongBoardCellModel";
import { SongBoardModel } from "./SongBoardModel";

export class SongBoardTrackCells
{
  static of(score: Score, performed: PerformedScore | null, track: string): { readonly columns: readonly SongBoardColumn[]; readonly cells: readonly SongBoardCell[] }
  {
    const timeline = SongBoardModel.timeline(score, performed);
    const columns = timeline.map((entry, index) => SongBoardModel.column(score, entry.marker, index));
    const audio = (performed?.audio ?? []).filter((clip) => clip.track === track);
    const cells = columns.map((column, index) => SongBoardCellModel.build(score, column, timeline[index], track, null, new Map(), audio));

    return { columns, cells: SongBoardAudioCarry.apply(cells, columns) };
  }
}
