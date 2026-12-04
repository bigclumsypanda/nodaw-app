import type { SongSummary } from "@/Application/Songs/Interfaces/SongSummary";

export interface ProjectFileSummary
{
  readonly name: string;
  readonly songs: readonly SongSummary[];
  readonly soundCount: number;
}
