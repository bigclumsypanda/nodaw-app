import { ASSISTANT_FILES_OFF } from "@/Application/AssistantFiles/Config/AssistantFilesConfig";
import type { AssistantFileServices } from "@/Application/AssistantFiles/Interfaces/AssistantFileServices";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

import type { MusicToolSetDependencies } from "../Interfaces/MusicToolSetDependencies";

export class AssistantFileAccess
{
  private readonly services: AssistantFileServices | undefined;
  private readonly projectFiles: ProjectFileService;

  constructor(dependencies: Pick<MusicToolSetDependencies, "assistantFiles" | "projectFiles">)
  {
    this.services = dependencies.assistantFiles;
    this.projectFiles = dependencies.projectFiles;
  }

  async open(): Promise<AssistantFileServices | string>
  {
    if (this.services === undefined) {
      return "File actions need the NoDAW desktop app; they are not available here.";
    }

    if (!(await this.services.enabled())) {
      return ASSISTANT_FILES_OFF;
    }

    return this.services;
  }

  async record(services: AssistantFileServices, tool: string, summary: string): Promise<void>
  {
    const project = this.projectFiles.current();

    if (project !== null) {
      await services.activity.record(project.id, tool, summary);
    }
  }

  static failure(error: unknown): string
  {
    return error instanceof Error ? error.message : String(error);
  }
}
