import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";

export class SongScores
{
  static with(files: ProjectFileService, score: string): ProjectFile
  {
    const project = files.get();

    return ProjectSongEdits.withScore(project, files.activeSong().id, score, project.updatedAt);
  }
}
