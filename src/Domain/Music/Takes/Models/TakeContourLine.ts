import { TAKE_ENERGY } from "../Config/TakeEnergyConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeSpan } from "../Types/TakeSpan";
import { TakeEnergyMeter } from "./TakeEnergyMeter";

export class TakeContourLine
{
  private static readonly REST_BEATS = 1.5;
  private static readonly SLIP_SEMITONES = 6;

  static segments(analysis: TakeAnalysis, window: TakeSpan, place: (seconds: number) => number | null): { readonly x: number; readonly y: number }[][]
  {
    const voice = new TakeEnergyMeter(analysis).voice();
    const length = window.end - window.start;

    if (voice === null || length <= 0) {
      return [];
    }

    const low = voice.low - 2;
    const span = Math.max(1, voice.high + 2 - low);
    const segments: { x: number; y: number }[][] = [];
    let previous: TakeAnalysis["vocalContour"][number] | null = null;

    const voiced = analysis.vocalContour.filter((beat) => beat.voiced >= TAKE_ENERGY.voicedBeat);

    for (const [index, beat] of voiced.entries()) {
      if (TakeContourLine.leap(beat.pitch, voiced[index - 1]?.pitch, voiced[index + 1]?.pitch)) {
        continue;
      }

      const at = place((beat.start + beat.end) / 2);

      if (at === null || at < window.start || at > window.end) {
        previous = null;
        continue;
      }

      const rested = previous === null || beat.start - previous.end > (previous.end - previous.start) * TakeContourLine.REST_BEATS;
      const point = { x: (at - window.start) / length, y: Math.max(0, Math.min(1, 1 - (beat.pitch - low) / span)) };

      if (rested) {
        segments.push([point]);
      } else {
        segments.at(-1)?.push(point);
      }

      previous = beat;
    }

    return segments;
  }

  private static leap(pitch: number, before: number | undefined, after: number | undefined): boolean
  {
    const far = (other: number | undefined): boolean => other !== undefined && Math.abs(pitch - other) >= TakeContourLine.SLIP_SEMITONES;

    return far(before) && far(after);
  }
}
