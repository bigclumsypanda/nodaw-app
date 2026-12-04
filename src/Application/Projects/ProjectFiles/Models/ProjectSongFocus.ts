import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";

export class ProjectSongFocus
{
  static afterStep(from: ProjectFile, to: ProjectFile, active: string): string
  {
    const touched = to.songs.filter((song) => !from.songs.includes(song));

    if (touched.some((song) => song.id === active)) {
      return active;
    }

    return touched[0]?.id ?? ProjectSongFocus.kept(from, to, active);
  }

  static kept(from: ProjectFile, to: ProjectFile, active: string): string
  {
    if (ProjectSongs.find(to, active) !== undefined) {
      return active;
    }

    const index = Math.max(0, from.songs.findIndex((song) => song.id === active));
    const neighbour = to.songs[Math.min(index, to.songs.length - 1)];

    return neighbour?.id ?? ProjectSongs.latest(to).id;
  }
}
