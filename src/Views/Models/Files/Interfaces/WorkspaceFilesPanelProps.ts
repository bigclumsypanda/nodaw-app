import type { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import type { WorkspaceFileReading } from "@/Application/Projects/Workspace/Types/WorkspaceFileReading";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

import type { WorkspaceTakeServices } from "./WorkspaceTakeServices";

export interface WorkspaceFilesPanelProps
{
  readonly files: readonly WorkspaceFile[];
  readonly service: WorkspaceFileService;
  readonly read: (file: WorkspaceFile, part: number) => Promise<WorkspaceFileReading>;
  readonly takes?: WorkspaceTakeServices;
  readonly dropping?: boolean;
  readonly onMention: (file: WorkspaceFile) => void;
  readonly onUndo: () => void;
}
