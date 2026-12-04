import type { SongAudioPiece } from "../Types/SongAudioPiece";

export interface SongAudioPlaying
{
  readonly piece: Pick<SongAudioPiece, "audio" | "selection" | "column">;
  readonly before: number;
  readonly left: number;
  readonly seconds: number | null;
  readonly next: number;
}
