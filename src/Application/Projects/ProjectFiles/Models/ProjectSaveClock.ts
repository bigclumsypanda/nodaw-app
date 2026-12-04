import type { ProjectFileService } from "./ProjectFileService";

export class ProjectSaveClock
{
  private readonly projectFiles: Pick<ProjectFileService, "current" | "persistedRevision">;
  private readonly now: () => Date;
  private key: string | null = null;
  private persisted = 0;
  private savedAt: Date | null = null;

  constructor(projectFiles: Pick<ProjectFileService, "subscribe" | "current" | "persistedRevision">, now: () => Date = () => new Date())
  {
    this.projectFiles = projectFiles;
    this.now = now;
    this.observe();
    projectFiles.subscribe(() => this.observe());
  }

  lastSaved(): Date | null
  {
    this.observe();

    return this.savedAt;
  }

  private observe(): void
  {
    const key = this.projectFiles.current()?.id ?? null;
    const persisted = this.projectFiles.persistedRevision;

    if (key !== this.key) {
      this.key = key;
      this.savedAt = null;
    } else if (persisted !== this.persisted && persisted > 0) {
      this.savedAt = this.now();
    }

    this.persisted = persisted;
  }
}
