import type { StoredWorkspaceFile } from "@/Application/Ports/Interfaces/StoredWorkspaceFile";
import type { WorkspaceFilePort } from "@/Application/Ports/Interfaces/WorkspaceFilePort";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectMetadata } from "@/Domain/Project/Interfaces/ProjectMetadata";
import type { SongMetadata } from "@/Domain/Project/Interfaces/SongMetadata";
import { SongMetadataEdits } from "@/Domain/Project/Models/SongMetadataEdits";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";

import type { ProjectFileService } from "../../ProjectFiles/Models/ProjectFileService";

export class SongMetadataService
{
  private readonly files: ProjectFileService;
  private readonly port: WorkspaceFilePort;

  constructor(files: ProjectFileService, port: WorkspaceFilePort)
  {
    this.files = files;
    this.port = port;
  }

  pickCover(): Promise<StoredWorkspaceFile | null>
  {
    return this.port.pickCoverPicture();
  }

  async importDroppedCover(paths: readonly string[]): Promise<StoredWorkspaceFile>
  {
    const dropped = await this.port.importDroppedWorkspaceFiles(paths);
    const picture = dropped.files[0];

    if (picture === undefined) {
      throw new Error(dropped.rejected.join("; ") || "the dropped picture could not be read");
    }

    return picture;
  }

  saveSong(id: string, metadata: SongMetadata, cover: StoredWorkspaceFile | null = null): void
  {
    const now = new Date().toISOString();
    const { project, fileId } = this.withCover(this.files.get(), cover, now);
    const next = SongMetadataEdits.song(project, id, fileId === null ? metadata : { ...metadata, cover: fileId }, now);

    if (next !== this.files.get()) {
      this.files.update(next, `song metadata ${id}`, "song");
    }
  }

  saveProject(metadata: ProjectMetadata, cover: StoredWorkspaceFile | null = null): void
  {
    const now = new Date().toISOString();
    const { project, fileId } = this.withCover(this.files.get(), cover, now);
    const next = SongMetadataEdits.project(project, fileId === null ? metadata : { ...metadata, cover: fileId }, now);

    if (next !== this.files.get()) {
      this.files.update(next, "album metadata", "project");
    }
  }

  private withCover(project: ProjectFile, cover: StoredWorkspaceFile | null, now: string): { readonly project: ProjectFile; readonly fileId: string | null }
  {
    if (cover === null) {
      return { project, fileId: null };
    }

    const addition = WorkspaceFileEdits.add(project, [{ name: cover.name, mediaType: cover.mediaType, sizeBytes: cover.size, sha256: cover.sha256 }], now);

    return { project: addition.project, fileId: addition.files[0]?.id ?? null };
  }
}
