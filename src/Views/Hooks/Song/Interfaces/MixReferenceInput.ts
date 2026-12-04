import type { AnalysisPort } from "@/Application/Ports/Interfaces/AnalysisPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ReferenceDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export interface MixReferenceInput
{
  readonly analysis: Pick<AnalysisPort, "pickReference" | "measureReference"> | undefined;
  readonly projectFiles: ProjectFileService;
  readonly reference: ReferenceDef | null;
  readonly apply: (commands: readonly ScoreCommand[]) => void;
  readonly onError: (message: string) => void;
}
