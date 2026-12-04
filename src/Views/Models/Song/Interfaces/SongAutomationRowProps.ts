import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { SongBoardColumn } from "../Types/SongBoardColumn";
import type { SongAutomationLane } from "./SongAutomationLane";

export interface SongAutomationRowProps
{
  readonly score: Score;
  readonly track: string;
  readonly lane: SongAutomationLane;
  readonly columns: readonly SongBoardColumn[];
  readonly widths: readonly number[];
  readonly onCommands: (commands: readonly ScoreCommand[]) => void;
}
