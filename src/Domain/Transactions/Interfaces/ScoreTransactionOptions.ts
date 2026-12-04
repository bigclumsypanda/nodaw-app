import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { ScoreTransactionSource } from "../Types/ScoreCommand";

export interface ScoreTransactionOptions
{
  readonly source?: ScoreTransactionSource;
  readonly expectedRevision?: string;
  readonly projectEdit?: (project: ProjectFile) => ProjectFile;
  readonly keepValid?: boolean;
}
