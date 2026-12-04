import type { ProjectRecoveryMeta } from "@/Application/Projects/Recovery/Interfaces/ProjectRecoveryMeta";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

import type { ProjectSampleAsset } from "./ProjectSampleAsset";

export interface OpenedProjectRecovery
{
  readonly project: ProjectFile;
  readonly meta: ProjectRecoveryMeta;
  readonly sounds?: readonly { readonly name: string; readonly text: string }[];
  readonly samples?: readonly ProjectSampleAsset[];
  readonly pluginStates?: readonly ProjectSampleAsset[];
}
