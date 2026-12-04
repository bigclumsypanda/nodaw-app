import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";

export interface SongPartSpan
{
  readonly first: PlaybackFormPart;
  readonly last: PlaybackFormPart;
}
