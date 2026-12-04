import type { CapturedSoundResult } from "@/Application/Plugins/Interfaces/CapturedSoundResult";
import type { PluginParamTuningResult } from "@/Application/Plugins/Interfaces/PluginParamTuningResult";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

export interface PluginSlotDone
{
  readonly sound: ProjectPluginSound;
  readonly commands: readonly ScoreCommand[];
  readonly captured: CapturedSoundResult;
  readonly tuning: PluginParamTuningResult;
  readonly plugin: string;
}
