import type { ProjectTextAssetRequest } from "../Types/ProjectAssetsRequest";
import type { ProjectSongText } from "../Types/ProjectSongText";

export interface ProjectFileEntries
{
  readonly manifestJson: string;
  readonly songs: readonly ProjectSongText[];
  readonly plugins?: readonly ProjectTextAssetRequest[];
}
