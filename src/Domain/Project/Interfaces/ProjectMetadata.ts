import type { SongCreditField } from "../Types/SongCreditField";
import type { SongCredits } from "../Types/SongCredits";

export interface ProjectMetadata
{
  readonly authorship: boolean;
  readonly credits: SongCredits;
  readonly album: string | null;
  readonly genre: string | null;
  readonly year: string | null;
  readonly cover: string | null;
  readonly excluded: readonly SongCreditField[];
}
