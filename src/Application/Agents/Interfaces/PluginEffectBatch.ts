import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginSlotReport } from "./PluginSlotReport";

export interface PluginEffectBatch
{
  readonly args: ReadonlyMap<string, string>;
  readonly commands: readonly ScoreCommand[];
  readonly projectEdit: (project: ProjectFile) => ProjectFile;
  readonly stamp: ProjectStamp;
  readonly reports: readonly PluginSlotReport[];
  readonly refused: readonly string[];
}
