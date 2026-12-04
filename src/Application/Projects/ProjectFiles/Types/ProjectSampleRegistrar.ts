import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import type { RefusedProjectSample } from "@/Application/Ports/Interfaces/RefusedProjectSample";

export interface ProjectSampleRegistrar
{
  readonly register: (samples: readonly ProjectSampleAsset[]) => Promise<readonly RefusedProjectSample[]>;
  readonly release: (names: readonly string[]) => Promise<void>;
}
