import type { ProjectFile } from "./ProjectFile";
import type { ProjectSong } from "./ProjectSong";

export interface ProjectSongChange
{
  readonly project: ProjectFile;
  readonly song: ProjectSong;
}
