import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";

export interface MusicToolApplyOptions
{
  readonly details?: Readonly<Record<string, unknown>>;
  readonly unchangedHint?: string;
  readonly projectEdit?: (project: ProjectFile) => ProjectFile;
  readonly keepValid?: boolean;
  readonly rejected?: readonly string[];
}
