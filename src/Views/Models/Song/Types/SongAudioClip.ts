import type { TakeClipPlacement } from "@/Application/Audio/Interfaces/TakeClipPlacement";
import type { TrackTake } from "@/Domain/Music/Score/Types/ScoreAst";

export interface SongAudioClip
{
  readonly file: string;
  readonly take: TrackTake;
  readonly from: number;
  readonly bars: number;
  readonly offset: number | null;
  readonly songBars: number | null;
  readonly at: number;
  readonly beat: number;
  readonly beats: number;
  readonly gain: number;
  readonly fadeIn: number;
  readonly fadeOut: number;
  readonly muted: boolean;
  readonly sectionBars: number;
  readonly placed: TakeClipPlacement | null;
}
