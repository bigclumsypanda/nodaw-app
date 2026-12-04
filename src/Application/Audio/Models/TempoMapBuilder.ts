import { PLAN_SAMPLE_RATE } from "@/Application/Audio/Config/AudioPlanConfig";
import type { MeterChange } from "@/Application/Audio/Types/MeterChange";
import type { TempoMap } from "@/Application/Audio/Types/TempoMap";
import type { PerformedScore } from "@/Domain/Music/Expansion/Types/PerformedTypes";
import type { Score } from "@/Domain/Music/Score/Types/ScoreAst";

export class TempoMapBuilder
{
  static build(score: Score, performed: PerformedScore): { map: TempoMap; durationFrames: number; framesAt: (tick: number) => number }
  {
    interface Segment
    {
      readonly startTick: number;
      readonly bpm: number;
      readonly framesAtStart: number;
    }

    const segments: Segment[] = [];
    const changes: Array<{ frame: number; bpm: number }> = [];
    const meters: MeterChange[] = [];
    let frames = 0;
    let previousBpm: number | null = null;

    for (const marker of performed.markers) {
      const section = score.sections.find((candidate) => candidate.name === marker.section);
      const bpm = section?.tempo ?? score.header.tempo;

      segments.push({ startTick: marker.startTick, bpm, framesAtStart: frames });

      if (bpm !== previousBpm) {
        changes.push({ frame: frames, bpm });
        previousBpm = bpm;
      }

      const meterNum = section?.meterNum ?? score.header.meterNum;
      const meterDen = section?.meterDen ?? score.header.meterDen;
      const meter = meters.at(-1);

      if (meter === undefined || meter.numerator !== meterNum || meter.denominator !== meterDen) {
        meters.push({ frame: frames, numerator: meterNum, denominator: meterDen });
      }

      const barTicks = Math.round(meterNum * (4 / meterDen) * performed.ticksPerQuarter);
      frames += TempoMapBuilder.ticksToFrames(marker.bars * barTicks, bpm, performed.ticksPerQuarter);
    }

    if (segments.length === 0) {
      segments.push({ startTick: 0, bpm: score.header.tempo, framesAtStart: 0 });
      changes.push({ frame: 0, bpm: score.header.tempo });
    }

    const durationFrames = frames;

    const framesAt = (tick: number): number => {
      let low = 0;
      let high = segments.length - 1;
      let index = 0;

      while (low <= high) {
        const middle = (low + high) >> 1;
        const segment = segments[middle];

        if (segment !== undefined && segment.startTick <= tick) {
          index = middle;
          low = middle + 1;
        } else {
          high = middle - 1;
        }
      }

      const segment = segments[index] ?? { startTick: 0, bpm: score.header.tempo, framesAtStart: 0 };

      return segment.framesAtStart + TempoMapBuilder.ticksToFrames(tick - segment.startTick, segment.bpm, performed.ticksPerQuarter);
    };

    const common = meters.every((meter) => meter.numerator === 4 && meter.denominator === 4);
    const map: TempoMap = common ? { bpm: score.header.tempo, changes } : { bpm: score.header.tempo, changes, meters };

    return { map, durationFrames, framesAt };
  }

  static ticksToFrames(ticks: number, bpm: number, ticksPerQuarter: number): number
  {
    const secondsPerTick = 60 / Math.max(1, bpm) / ticksPerQuarter;

    return Math.max(0, Math.round(ticks * secondsPerTick * PLAN_SAMPLE_RATE));
  }
}
