import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { ProjectFileAccessor } from "./ProjectFileAccessor";

export interface ProjectSongHost extends ProjectFileAccessor
{
  activeSong(): ProjectSong;
  activateSong(id: string): void;
}
