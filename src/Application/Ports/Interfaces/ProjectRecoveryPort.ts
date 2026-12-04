import type { OpenedProjectRecovery } from "@/Application/Ports/Interfaces/OpenedProjectRecovery";
import type { ProjectId } from "@/Domain/Project/Types/ProjectId";

import type { ProjectRecoveryMeta } from "../../Projects/Recovery/Interfaces/ProjectRecoveryMeta";
import type { ProjectRecoverySnapshotInput } from "../../Projects/Recovery/Interfaces/ProjectRecoverySnapshotInput";

export interface ProjectRecoveryPort
{
  writeProjectRecovery(input: ProjectRecoverySnapshotInput): Promise<void>;
  openProjectRecovery(projectId: ProjectId): Promise<OpenedProjectRecovery>;
  listProjectRecovery(): Promise<{ readonly records: readonly ProjectRecoveryMeta[]; readonly diagnostics: readonly string[] }>;
  retireProjectRecovery(projectId: ProjectId, persistedRevision: number): Promise<void>;
  deleteProjectRecovery(projectId: ProjectId): Promise<void>;
  runProjectRecoveryRetention(): Promise<{ readonly removed: number; readonly remaining: number }>;
}
