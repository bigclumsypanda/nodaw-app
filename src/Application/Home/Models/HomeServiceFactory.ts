import type { DatabaseService } from "@/Application/Persistence/Interfaces/DatabaseService";
import type { NativeBridge } from "@/Application/Ports/Interfaces/NativeBridge";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { HomeService } from "../Interfaces/HomeService";
import { ProjectFileSummarizer } from "./ProjectFileSummarizer";

export class HomeServiceFactory
{
  static create(bridge: NativeBridge, persistence: DatabaseService): HomeService
  {
    const projectFiles = new ProjectFileService(bridge, bridge);

    return {
      projectFiles,
      async openProjectFile(path)
      {
        await projectFiles.flush();
        await bridge.registerKnownProject(path);
        const project = await projectFiles.openProject(path);
        const now = new Date().toISOString();
        await persistence.documents.upsert({ id: project.id, filePath: path, fileName: path.split(/[\\/]/u).at(-1) ?? project.name, title: project.name, updatedAt: now }).catch(() => undefined);
        await persistence.recents.recordOpen(project.id, now).catch(() => undefined);
      },
      async createProjectFile(name)
      {
        await projectFiles.flush();
        projectFiles.createProject(name);
      },
      async pickAndOpenProjectFile()
      {
        const picked = await bridge.pickOpenProjectFile();

        if (picked !== null) {
          await this.openProjectFile(picked.path);
        }
      },
      async summarizeProjectFile(path)
      {
        await bridge.registerKnownProject(path);
        const opened = await bridge.openProjectFile(path);

        return ProjectFileSummarizer.summarize(opened.project, opened.sounds.length);
      },
      dispose()
      {
        projectFiles.dispose();
      },
    };
  }
}
