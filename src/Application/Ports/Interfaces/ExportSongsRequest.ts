import type { RenderPlan } from "@/Application/Audio/Types/RenderPlan";
import type { SongTagValues } from "@/Domain/Project/Interfaces/SongTagValues";

export interface ExportSongsEntry
{
  readonly number: number;
  readonly title: string;
  readonly tags: SongTagValues;
  readonly fileName: string;
  readonly plan: RenderPlan;
  readonly credits?: string;
}

export interface ExportSongsRequest
{
  readonly run: string;
  readonly folder: string;
  readonly assistant?: boolean;
  readonly overwrite?: boolean;
  readonly format: "mp3" | "wav" | "flac";
  readonly loudness: "match" | "own";
  readonly songs: readonly ExportSongsEntry[];
}
