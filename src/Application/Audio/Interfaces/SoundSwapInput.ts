import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export interface SoundSwapInput
{
  readonly score: Score;
  readonly performed: PerformedScore | null;
  readonly track: string;
  readonly content: ContentLookup;
  readonly anchor?: string;
}
