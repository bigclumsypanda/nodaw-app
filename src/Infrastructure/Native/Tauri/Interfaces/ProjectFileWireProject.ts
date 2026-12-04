import type { ProjectSampleAsset } from "@/Application/Ports/Interfaces/ProjectSampleAsset";
import type { ProjectSongText } from "@/Application/Projects/ProjectFiles/Types/ProjectSongText";

import type { ProjectFileWireSound } from "./ProjectFileWireSound";

export interface ProjectFileWireProject
{
  readonly manifest: unknown;
  readonly songs: readonly ProjectSongText[];
  readonly sounds: readonly ProjectFileWireSound[];
  readonly samples: readonly ProjectSampleAsset[];
  readonly plugins: readonly ProjectFileWireSound[];
  readonly pluginStates: readonly ProjectSampleAsset[];
}
