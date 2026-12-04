import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { ProjectSaveClock } from "@/Application/Projects/ProjectFiles/Models/ProjectSaveClock";

export class McpProjectFileLine
{
  static describe(projectFiles: Pick<ProjectFileService, "current" | "canonicalPath" | "revision" | "persistedRevision">, saves: Pick<ProjectSaveClock, "lastSaved">): string | null
  {
    if (projectFiles.current() === null) {
      return null;
    }

    const path = projectFiles.canonicalPath();

    if (path === null) {
      return "Project file: none yet (a new project; save_project with a path keeps it when the user asks).";
    }

    if (projectFiles.revision !== projectFiles.persistedRevision) {
      return `Project file: ${path} (changes being saved).`;
    }

    const savedAt = saves.lastSaved();

    return `Project file: ${path} (saved${savedAt === null ? "" : ` at ${McpProjectFileLine.clock(savedAt)}`}).`;
  }

  private static clock(date: Date): string
  {
    return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
}
