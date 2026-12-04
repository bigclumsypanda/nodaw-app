import type { PerformedAudioClip } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { TrackTake } from "@/Domain/Music/Score/Types/ScoreAst";

export interface TakeClipAssetSource
{
  readonly file: string;
  readonly stem: TrackTake;
  readonly clip: PerformedAudioClip;
}
