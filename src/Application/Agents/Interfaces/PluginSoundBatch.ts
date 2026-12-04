import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginTunedSound } from "./PluginTunedSound";

export interface PluginSoundBatch
{
  readonly commands: readonly ScoreCommand[];
  readonly projectEdit: (project: ProjectFile) => ProjectFile;
  readonly stamp: ProjectStamp;
  readonly assigned: readonly { readonly track: string; readonly sound: string; readonly macros: readonly string[]; readonly limited: boolean }[];
  readonly tuned: readonly PluginTunedSound[];
}
