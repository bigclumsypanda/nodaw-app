import type { ContentLookup } from "@/Application/Content/Interfaces/ContentLookup";
import { DependencyLockReconciler } from "@/Application/Content/Models/DependencyLockReconciler";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export class ProjectContentLocks
{
  private provider: (() => ContentLookup) | null = null;

  setProvider(provider: () => ContentLookup): void
  {
    this.provider = provider;
  }

  reconcile(project: ProjectFile): ProjectFile
  {
    const provider = this.provider;

    if (provider === null) {
      return project;
    }

    const dependencies = DependencyLockReconciler.reconcile(project.songs.map((song) => song.score), provider(), project.dependencies);

    if (dependencies === project.dependencies) {
      return project;
    }

    return { ...project, dependencies };
  }
}
