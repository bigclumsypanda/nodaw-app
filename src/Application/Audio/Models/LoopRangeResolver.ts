import type { LoopRange } from "@/Application/Audio/Interfaces/LoopRange";
import type { LoopRequest } from "@/Application/Audio/Interfaces/LoopRequest";
import type { EngineStatus } from "@/Application/Ports/Interfaces/EngineStatus";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

import { TempoMapBuilder } from "./TempoMapBuilder";

export class LoopRangeResolver
{
  static playStart(status: EngineStatus | null): number | null
  {
    if (status === null || status.loopStart === null || status.loopEnd === null) {
      return null;
    }

    const inside = status.positionFrames >= status.loopStart && status.positionFrames < status.loopEnd;

    return inside ? null : status.loopStart;
  }

  static resolve(score: Score, performed: PerformedScore, request: LoopRequest): LoopRange | null
  {
    const variant = request.variant ?? null;

    const index = performed.markers.findIndex((marker) =>
      marker.section === request.section
      && (request.occurrence === undefined || request.occurrence === null || marker.occurrence === request.occurrence)
      && (request.variant === undefined || (marker.variant ?? null) === variant)
    );

    if (index === -1) {
      return null;
    }

    const marker = performed.markers[index];

    if (marker === undefined) {
      return null;
    }

    const tempo = TempoMapBuilder.build(score, performed);
    const next = performed.markers[index + 1] ?? null;
    const startFrame = tempo.framesAt(marker.startTick);

    return {
      startFrame,
      endFrame: next === null ? tempo.durationFrames : tempo.framesAt(next.startTick),
    };
  }
}
