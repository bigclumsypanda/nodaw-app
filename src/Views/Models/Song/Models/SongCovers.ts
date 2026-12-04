import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import { SongMetadataRules } from "@/Domain/Project/Models/SongMetadataRules";

export class SongCovers
{
  static sha(project: ProjectFile, id: string | null): string | null
  {
    if (id === null || !SongMetadataRules.isCover(project.files, id)) {
      return null;
    }

    return project.files.find((file) => file.id === id)?.sha256 ?? null;
  }

  static of(project: ProjectFile, song: ProjectSong): string | null
  {
    return SongCovers.sha(project, song.metadata.cover) ?? SongCovers.sha(project, project.metadata.cover);
  }
}
