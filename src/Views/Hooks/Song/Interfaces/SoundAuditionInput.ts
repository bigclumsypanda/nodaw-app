import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import type { PlaybackSession } from "@/Application/Audio/Models/PlaybackSession";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import type { SongPartRef } from "@/Views/Models/Song/Types/SongSelection";

export interface SoundAuditionInput
{
  readonly session: PlaybackSession;
  readonly score: string;
  readonly parsed: Score;
  readonly performed: PerformedScore | null;
  readonly parts: readonly PlaybackFormPart[];
  readonly selectedPart: SongPartRef | null;
  readonly playing: boolean;
  readonly engineLoop: { readonly start: number; readonly end: number } | null;
  readonly soloOf: (track: string) => boolean;
  readonly onSolo: (track: string, solo: boolean) => Promise<void>;
  readonly onLoopValue: (value: string) => void;
  readonly onCommit: (commands: readonly ScoreCommand[]) => void;
}
