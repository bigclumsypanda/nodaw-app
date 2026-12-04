import type { ProjectFile } from "../Interfaces/ProjectFile";

export class ProjectMetadataHistory
{
  private past: ProjectFile[] = [];
  private future: ProjectFile[] = [];

  reset(): void
  {
    this.past = [];
    this.future = [];
  }

  record(current: ProjectFile): void
  {
    this.past.push(current);
    this.past = this.past.slice(-100);
    this.future = [];
  }

  undo(current: ProjectFile): ProjectFile | undefined
  {
    const previous = this.past.pop();

    if (previous !== undefined) {
      this.future.push(current);
    }

    return previous;
  }

  redo(current: ProjectFile): ProjectFile | undefined
  {
    const next = this.future.pop();

    if (next !== undefined) {
      this.past.push(current);
    }

    return next;
  }
}
