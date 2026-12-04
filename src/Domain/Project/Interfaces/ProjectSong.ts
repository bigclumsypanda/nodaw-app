import type { ProjectFrozenStem } from "../Types/ProjectFrozenStem";
import type { SongMetadata } from "./SongMetadata";

export interface ProjectSong
{
  readonly id: string;
  readonly name: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly score: string;
  readonly frozen: readonly ProjectFrozenStem[];
  readonly metadata: SongMetadata;
}
