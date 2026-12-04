import type { WorkspaceFileReading } from "@/Application/Projects/Workspace/Types/WorkspaceFileReading";
import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

import type { WorkspaceTakeServices } from "./WorkspaceTakeServices";

export interface WorkspaceFilePreviewDialogProps
{
  readonly file: WorkspaceFile | null;
  readonly thumbnail: string | null | undefined;
  readonly read: (file: WorkspaceFile, part: number) => Promise<WorkspaceFileReading>;
  readonly takes?: WorkspaceTakeServices;
  readonly onClose: () => void;
  readonly onMention: (file: WorkspaceFile) => void;
  readonly onSaveCopy: (file: WorkspaceFile) => void;
}
