import type { SongCredits } from "../Types/SongCredits";
import type { SongExclusion } from "../Types/SongExclusion";

export interface SongMetadata
{
  readonly credits: SongCredits;
  readonly genre: string | null;
  readonly year: string | null;
  readonly isrc: string | null;
  readonly comment: string | null;
  readonly lyrics: string | null;
  readonly cover: string | null;
  readonly excluded: readonly SongExclusion[];
}
