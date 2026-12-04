import type { WorkspaceFile } from "@/Domain/Project/Interfaces/WorkspaceFile";

import type { WorkspaceFileUpload } from "./WorkspaceFileUpload";

export interface WorkspaceFileSink
{
  add(upload: WorkspaceFileUpload): Promise<WorkspaceFile | null>;
}
