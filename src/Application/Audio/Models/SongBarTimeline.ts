import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { SongPosition } from "@/Domain/Music/Score/Types/SongPosition";

export class SongBarTimeline
{
  static tickAt(performed: Pick<PerformedScore, "markers" | "durationTicks" | "ticksPerQuarter">, position: SongPosition): number | null
  {
    let first = 1;

    for (const [index, marker] of performed.markers.entries()) {
      const end = performed.markers[index + 1]?.startTick ?? performed.durationTicks;

      if (position.bar < first + marker.bars) {
        const barTicks = (end - marker.startTick) / Math.max(1, marker.bars);
        const tick = marker.startTick + (position.bar - first) * barTicks + (position.beat - 1) * performed.ticksPerQuarter;

        return tick < end ? Math.round(tick) : null;
      }

      first += marker.bars;
    }

    return null;
  }
}
