import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { PluginMacroCandidate } from "./PluginMacroCandidate";

export interface PluginAssignment
{
  readonly commands: readonly ScoreCommand[];
  readonly sound: ProjectPluginSound;
  readonly macros: readonly PluginMacroCandidate[];
  readonly limited: boolean;
  readonly effect: boolean;
}
