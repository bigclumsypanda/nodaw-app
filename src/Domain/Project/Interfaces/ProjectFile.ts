import type { ProjectDependencyLock } from "../Types/ProjectDependencyLock";
import type { ProjectId } from "../Types/ProjectId";
import type { ProjectPinnedRender } from "../Types/ProjectPinnedRender";
import type { ProjectPluginLock } from "../Types/ProjectPluginLock";
import type { ProjectPluginSound } from "../Types/ProjectPluginSound";
import type { ProjectPortability } from "../Types/ProjectPortability";
import type { ProjectAgentConfiguration } from "./ProjectAgentConfiguration";
import type { ProjectMetadata } from "./ProjectMetadata";
import type { ProjectSong } from "./ProjectSong";
import type { WorkspaceFile } from "./WorkspaceFile";

export interface ProjectFile
{
  readonly id: ProjectId;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly songs: readonly ProjectSong[];
  readonly engine: string | null;
  readonly dependencies: readonly ProjectDependencyLock[];
  readonly pinned: readonly ProjectPinnedRender[];
  readonly pluginSounds: readonly ProjectPluginSound[];
  readonly plugins: readonly ProjectPluginLock[];
  readonly portable: ProjectPortability;
  readonly agentConfiguration: ProjectAgentConfiguration;
  readonly files: readonly WorkspaceFile[];
  readonly metadata: ProjectMetadata;
}
