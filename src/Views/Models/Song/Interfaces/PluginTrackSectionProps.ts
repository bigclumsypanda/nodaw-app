import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { PluginTrackActions } from "./PluginTrackActions";

export interface PluginTrackSectionProps
{
  readonly track: string;
  readonly sound: string;
  readonly pluginId: string | null;
  readonly project: ProjectFile;
  readonly song: ProjectSong;
  readonly actions: PluginTrackActions;
  readonly target?: "sound" | "chain";
}
