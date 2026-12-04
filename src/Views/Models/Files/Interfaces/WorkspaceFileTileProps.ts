import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

import type { WorkspaceTakeServices } from "./WorkspaceTakeServices";

export interface WorkspaceFileTileProps
{
  readonly file: WorkspaceFile;
  readonly thumbnail: string | null | undefined;
  readonly selected: boolean;
  readonly takes?: WorkspaceTakeServices;
  readonly onSelect: (file: WorkspaceFile) => void;
  readonly onOpen: (file: WorkspaceFile) => void;
}
