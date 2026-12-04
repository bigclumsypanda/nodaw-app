import type { NoteEvent, PerformedAudioClip } from "@/Domain/Music/Expansion/Types/PerformedTypes";

export interface SongBoardPlayed
{
  readonly notes: ReadonlyMap<string, ReadonlyMap<string, readonly NoteEvent[]>>;
  readonly audio: readonly PerformedAudioClip[];
}
