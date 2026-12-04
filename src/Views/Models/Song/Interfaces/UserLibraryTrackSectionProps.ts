import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { PluginTrackActions } from "./PluginTrackActions";

export interface UserLibraryTrackSectionProps
{
  readonly track: string;
  readonly sound: string;
  readonly song: ProjectSong;
  readonly actions: PluginTrackActions;
}
