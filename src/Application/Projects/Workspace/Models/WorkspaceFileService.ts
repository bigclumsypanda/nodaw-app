import type { StoredWorkspaceFile } from "@/Application/Ports/Interfaces/StoredWorkspaceFile";
import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";

import type { ProjectFileService } from "../../ProjectFiles/Models/ProjectFileService";
import type { WorkspaceFileAddResult } from "../Interfaces/WorkspaceFileAddResult";
import type { WorkspaceFileUpload } from "../Interfaces/WorkspaceFileUpload";

export class WorkspaceFileService
{
  private readonly files: ProjectFileService;
  private readonly port: WorkspaceFilePort;

  constructor(files: ProjectFileService, port: WorkspaceFilePort)
  {
    this.files = files;
    this.port = port;
  }

  async pick(): Promise<WorkspaceFileAddResult | null>
  {
    const project = this.files.current()?.id ?? null;
    const picked = await this.port.pickWorkspaceFiles();

    if (picked === null) {
      return null;
    }

    return this.commit(project, picked.files, picked.rejected);
  }

  async addDropped(paths: readonly string[]): Promise<WorkspaceFileAddResult>
  {
    const project = this.files.current()?.id ?? null;
    const dropped = await this.port.importDroppedWorkspaceFiles(paths);

    return this.commit(project, dropped.files, dropped.rejected);
  }

  async addNamed(paths: readonly string[], projectId: string | null = this.files.current()?.id ?? null): Promise<WorkspaceFileAddResult>
  {
    const named = await this.port.importNamedWorkspaceFiles(paths);

    return this.commit(projectId, named.files, named.rejected);
  }

  async add(uploads: readonly WorkspaceFileUpload[], projectId: string | null = this.files.current()?.id ?? null): Promise<WorkspaceFileAddResult>
  {
    const project = projectId;
    const stored: StoredWorkspaceFile[] = [];
    const rejected: string[] = [];

    for (const upload of uploads) {
      try {
        stored.push(await this.port.importWorkspaceFile(upload.name, upload.bytes));
      } catch (error) {
        rejected.push(error instanceof Error ? error.message : `${upload.name}: ${String(error)}`);
      }
    }

    return this.commit(project, stored, rejected);
  }

  rename(id: string, name: string): void
  {
    this.files.update(WorkspaceFileEdits.rename(this.files.get(), id, name), `rename file ${id}`, "files");
  }

  remove(id: string): void
  {
    this.files.update(WorkspaceFileEdits.remove(this.files.get(), id), `remove file ${id}`, "files");
  }

  read(file: WorkspaceFile): Promise<Uint8Array>
  {
    return this.port.readWorkspaceFile(file.sha256);
  }

  saveCopy(file: WorkspaceFile): Promise<boolean>
  {
    return this.port.exportWorkspaceFile(file.sha256, file.name);
  }

  private commit(projectId: string | null, stored: readonly StoredWorkspaceFile[], rejected: readonly string[]): WorkspaceFileAddResult
  {
    const project = this.files.current();

    if (project === null || project.id !== projectId || stored.length === 0) {
      return { added: [], rejected };
    }

    const incoming = stored.map((file) => ({ name: file.name, mediaType: file.mediaType, sizeBytes: file.size, sha256: file.sha256 }));
    const addition = WorkspaceFileEdits.add(project, incoming, new Date().toISOString());

    if (addition.project.files.length !== project.files.length) {
      this.files.update(addition.project, `add ${stored.length} file(s)`, "files");
    }

    return { added: addition.files, rejected };
  }
}
