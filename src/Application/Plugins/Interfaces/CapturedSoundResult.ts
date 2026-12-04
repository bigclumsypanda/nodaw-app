import type { PluginParamInfo, PluginParamPage } from "@/Application/Ports/Interfaces/PluginScanReport";
import type { ProjectStamp } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectStamp";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface CapturedSoundResult
{
  readonly sound: ProjectPluginSound;
  readonly limited: boolean;
  readonly infos: readonly PluginParamInfo[];
  readonly values: ReadonlyMap<number, number>;
  readonly pages: readonly PluginParamPage[];
  readonly unread: readonly number[];
  readonly stamp: ProjectStamp;
}
