import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";

import type { SongsExportRun } from "./SongsExportRun";

export interface SongsExportPanelProps
{
  readonly songs: readonly Pick<ProjectSong, "id" | "name">[];
  readonly preselected?: readonly string[] | null;
  readonly run: Pick<SongsExportRun, "running" | "step" | "result" | "error" | "start" | "cancel">;
  readonly project?: ProjectFile | null;
  readonly onClose: () => void;
  readonly onEditAlbum?: () => void;
}
