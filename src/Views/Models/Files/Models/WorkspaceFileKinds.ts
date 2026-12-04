import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

export class WorkspaceFileKinds
{
  static key(file: Pick<WorkspaceFile, "mediaType">): string
  {
    if (WorkspaceFiles.isImage(file)) {
      return "files.kinds.image";
    }

    return WorkspaceFiles.isAudio(file) ? "files.kinds.audio" : "files.kinds.document";
  }
}
