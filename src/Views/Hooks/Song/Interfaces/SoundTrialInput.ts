import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import type { SoundAudition } from "@/Views/Models/Song/Interfaces/SoundAudition";

export interface SoundTrialInput
{
  readonly audition: SoundAudition | undefined;
  readonly score: Score;
  readonly track: string;
  readonly apply: (commands: readonly ScoreCommand[]) => void;
}
