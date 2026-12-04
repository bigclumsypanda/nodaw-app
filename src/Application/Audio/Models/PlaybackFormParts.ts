import type { PlaybackFormPart } from "@/Application/Audio/Interfaces/PlaybackFormPart";
import { LoopRangeResolver } from "@/Application/Audio/Models/LoopRangeResolver";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class PlaybackFormParts
{
  static build(score: Score, performed: PerformedScore): readonly PlaybackFormPart[]
  {
    const parts: PlaybackFormPart[] = [];

    for (const marker of performed.markers) {
      const range = LoopRangeResolver.resolve(score, performed, {
        section: marker.section,
        occurrence: marker.occurrence,
        variant: marker.variant ?? null,
      });

      if (range !== null) {
        parts.push({
          section: marker.section,
          occurrence: marker.occurrence,
          variant: marker.variant ?? null,
          label: `${marker.section}#${marker.occurrence}${marker.variant === null ? "" : ` (${marker.variant})`}`,
          startFrame: range.startFrame,
          endFrame: range.endFrame,
        });
      }
    }

    return parts;
  }
}
