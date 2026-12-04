import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export interface SoundGearRowProps
{
  readonly score: Score;
  readonly track: string;
  readonly projectFiles: ProjectFileService;
  readonly onApply: (commands: readonly ScoreCommand[]) => void;
  readonly onNote: (note: string | null) => void;
}
