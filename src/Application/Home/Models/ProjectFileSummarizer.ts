import { SongSummarizer } from "@/Application/Songs/Models/SongSummarizer";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { ProjectFileSummary } from "../Interfaces/ProjectFileSummary";

export class ProjectFileSummarizer
{
  static summarize(project: ProjectFile, soundCount: number): ProjectFileSummary
  {
    return { name: project.name, songs: project.songs.map((song) => SongSummarizer.summarize(song)), soundCount };
  }
}
