import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export interface SongScoreCacheEntry
{
  readonly score: Score;
  performed: PerformedScore | null;
}
