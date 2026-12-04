import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export interface ScoreEditResult
{
  readonly score: Score;
  readonly changed: string[];
  readonly error?: string;
}
