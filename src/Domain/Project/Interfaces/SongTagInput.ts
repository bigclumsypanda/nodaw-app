import type { SongCredits } from "../Types/SongCredits";
import type { ProjectFile } from "./ProjectFile";
import type { ProjectSong } from "./ProjectSong";

export interface SongTagInput
{
  readonly project: ProjectFile;
  readonly song: ProjectSong;
  readonly authorship: SongCredits;
  readonly header: { readonly tempo: number; readonly keyTonic: string; readonly keyMode: string } | null;
  readonly year: string;
  readonly title?: string;
}
