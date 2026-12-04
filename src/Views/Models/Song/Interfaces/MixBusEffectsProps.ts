import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export interface MixBusEffectsProps
{
  readonly score: Score;
  readonly open: string | null;
  readonly onOpen: (target: string) => void;
}
