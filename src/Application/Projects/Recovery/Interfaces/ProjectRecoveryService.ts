import type { OpenedProjectRecovery } from "@/Application/Ports/Interfaces/OpenedProjectRecovery";
import type { ProjectId } from "@/Domain/Project/Types/ProjectId";

import type { ProjectRecoveryOffer } from "./ProjectRecoveryOffer";
import type { ProjectRecoverySnapshotInput } from "./ProjectRecoverySnapshotInput";

export interface ProjectRecoveryService
{
  scan(): Promise<{ readonly offers: readonly ProjectRecoveryOffer[]; readonly diagnostics: readonly string[] }>;
  open(projectId: ProjectId): Promise<OpenedProjectRecovery>;
  scheduleSnapshot(input: ProjectRecoverySnapshotInput): void;
  flushSnapshot(projectId: ProjectId): Promise<void>;
  retire(projectId: ProjectId, persistedRevision: number): Promise<void>;
  discard(projectId: ProjectId): Promise<void>;
  runRetention(): Promise<{ readonly removed: number; readonly remaining: number }>;
}
