import { DocumentStoreError } from "@/Application/Errors/DocumentStoreError";
import { PROJECT_LIMITS } from "@/Domain/Project/Config/ProjectLimits";
import { WORKSPACE_FILE_ID_PATTERN, WORKSPACE_FILE_LIMITS } from "@/Domain/Project/Config/WorkspaceFileConfig";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";
import { WorkspaceFiles } from "@/Domain/Project/Models/WorkspaceFiles";

import { WORKSPACE_FILE_MANIFEST_FIELDS } from "../Config/ProjectManifestConfig";
import { ProjectFieldReader } from "./ProjectFieldReader";

export class WorkspaceFileManifestCodec
{
  private static readonly SHA256 = /^[0-9a-f]{64}$/u;

  static encode(files: readonly WorkspaceFile[]): readonly Record<string, unknown>[]
  {
    return files.map((file) => ({ id: file.id, name: file.name, type: file.mediaType, size: file.sizeBytes, sha256: file.sha256, addedAt: file.addedAt }));
  }

  static decode(value: unknown): WorkspaceFile[]
  {
    if (value === undefined) {
      return [];
    }

    const files = ProjectFieldReader.array(value, WORKSPACE_FILE_LIMITS.maxFiles).map((entry) => WorkspaceFileManifestCodec.file(entry));
    const ids = new Set(files.map((file) => file.id));
    const names = new Set(files.map((file) => file.name.toLowerCase()));
    const total = files.reduce((sum, file) => sum + file.sizeBytes, 0);

    if (ids.size !== files.length || names.size !== files.length || total > WORKSPACE_FILE_LIMITS.maxTotalBytes) {
      throw new DocumentStoreError("schema_error", "duplicate files or too many file bytes");
    }

    return files;
  }

  private static file(entry: unknown): WorkspaceFile
  {
    const fields = ProjectFieldReader.object(entry, WORKSPACE_FILE_MANIFEST_FIELDS);
    const id = ProjectFieldReader.text(fields["id"], 8);
    const name = ProjectFieldReader.text(fields["name"], WORKSPACE_FILE_LIMITS.maxNameLength * 4);
    const mediaType = ProjectFieldReader.text(fields["type"], 64);
    const sizeBytes = ProjectFieldReader.integer(fields["size"]);
    const sha256 = ProjectFieldReader.text(fields["sha256"], 64);
    const addedAt = ProjectFieldReader.text(fields["addedAt"], PROJECT_LIMITS.maxTimestampLength);
    const type = WorkspaceFiles.typeOf({ mediaType });

    const valid = WORKSPACE_FILE_ID_PATTERN.test(id)
      && WorkspaceFileManifestCodec.isName(name)
      && type !== undefined
      && WorkspaceFiles.typeOfName(name) === type
      && sizeBytes > 0
      && sizeBytes <= WorkspaceFiles.maxBytes(type)
      && WorkspaceFileManifestCodec.isAnalysis(fields["analysis"], type.kind === "audio")
      && WorkspaceFileManifestCodec.SHA256.test(sha256)
      && addedAt.length > 0;

    if (!valid) {
      throw new DocumentStoreError("schema_error", "invalid file entry");
    }

    return { id, name, mediaType, sizeBytes, sha256, addedAt };
  }

  private static isAnalysis(value: unknown, audio: boolean): boolean
  {
    if (value === undefined) {
      return true;
    }

    const fields = ProjectFieldReader.object(value, ["version"]);

    return audio && ProjectFieldReader.integer(fields["version"]) > 0;
  }

  private static isName(name: string): boolean
  {
    return name.length > 0 && [...name].length <= WORKSPACE_FILE_LIMITS.maxNameLength && name.trim() === name && !name.startsWith(".") && !/[/\\]|\p{Cc}/u.test(name);
  }
}
