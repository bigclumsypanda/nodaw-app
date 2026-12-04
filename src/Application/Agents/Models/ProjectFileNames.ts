import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

export class ProjectFileNames
{
  static withExtension(requested: string | null, mediaType: string | null): string
  {
    const extension = mediaType === null ? undefined : WorkspaceFiles.typeOf({ mediaType })?.extension;
    const base = requested?.trim() || "file";

    if (WorkspaceFiles.typeOfName(base) !== undefined || extension === undefined) {
      return base;
    }

    return `${base}.${extension}`;
  }
}
