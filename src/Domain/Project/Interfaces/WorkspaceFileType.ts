import type { WorkspaceFileKind } from "../Types/WorkspaceFileKind";

// The native `WORKSPACE_FILE_TYPES` mirrors this list.
export interface WorkspaceFileType
{
  readonly extension: string;
  readonly aliases: readonly string[];
  readonly mediaType: string;
  readonly kind: WorkspaceFileKind;
}
