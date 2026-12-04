import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

import type { ProjectFileSummary } from "./ProjectFileSummary";

export interface HomeService
{
  readonly projectFiles: ProjectFileService;
  openProjectFile(path: string): Promise<void>;
  createProjectFile(name?: string): Promise<void>;
  pickAndOpenProjectFile(): Promise<void>;
  summarizeProjectFile(path: string): Promise<ProjectFileSummary>;
  dispose(): void;
}
