import { SCRATCH_FADER_RAMP_SECONDS, SCRATCH_MAX_SPEED, SCRATCH_STROKE_SECONDS } from "../Config/ScratchGestures";
import type { ScratchCurves, ScratchGesture, ScratchPoint } from "../Types/ScratchCurves";
import type { ScratchGestureShape } from "../Types/ScratchGestureShape";
import type { ScratchStroke } from "../Types/ScratchStroke";

export class ScratchGestureCurves
{
  static curves(gesture: ScratchGesture, shape: ScratchGestureShape): ScratchCurves
  {
    const length = Math.max(0.01, shape.seconds);
    const stroke = SCRATCH_STROKE_SECONDS[0] + (SCRATCH_STROKE_SECONDS[1] - SCRATCH_STROKE_SECONDS[0]) * Math.min(1, Math.max(0, shape.depth));
    const hand = Math.min(4, Math.max(0.25, shape.speed));
    const { motion, fader } = ScratchGestureCurves.shape(gesture, { length, stroke, hand });
    const clamped = motion.map((point) => ({ at: point.at, value: Math.max(-SCRATCH_MAX_SPEED, Math.min(SCRATCH_MAX_SPEED, point.value)) }));

    return { motion: clamped, fader, startOffset: Math.max(0, -ScratchGestureCurves.lowestTravel(clamped)) };
  }

  static travel(motion: ReadonlyArray<ScratchPoint>): number
  {
    let total = 0;

    for (let index = 1; index < motion.length; index += 1) {
      const previous = motion[index - 1];
      const point = motion[index];

      if (previous !== undefined && point !== undefined) {
        total += ((previous.value + point.value) / 2) * (point.at - previous.at);
      }
    }

    return total;
  }

  private static shape(gesture: ScratchGesture, context: { readonly length: number; readonly stroke: number; readonly hand: number }): { motion: ScratchPoint[]; fader: ScratchPoint[] }
  {
    const { length, stroke, hand } = context;
    const back = (count: number): ScratchStroke[] => ScratchGestureCurves.strokes(length, hand, Array.from({ length: count }, (_, index) => (index % 2 === 0 ? stroke : -stroke)));

    switch (gesture) {
      case "baby":
        return ScratchGestureCurves.played(back(2), (strokes) => [[0, ScratchGestureCurves.end(strokes)]]);
      case "forward":
        return ScratchGestureCurves.played(back(2), (strokes) => [[0, strokes[0]?.duration ?? 0]]);
      case "chirp":
        return ScratchGestureCurves.played(back(2), (strokes) => {
          const first = strokes[0]?.duration ?? 0;
          const second = strokes[1]?.duration ?? 0;

          return [[0, first * 0.6], [first + second * 0.4, first + second]];
        });
      case "transformer":
        return ScratchGestureCurves.played(back(2), (strokes) => {
          const end = ScratchGestureCurves.end(strokes);

          return Array.from({ length: 4 }, (_, index): [number, number] => [(end * 2 * index) / 8, (end * (2 * index + 1)) / 8]);
        });
      case "flare":
        return ScratchGestureCurves.played(back(2), (strokes) => {
          const first = strokes[0]?.duration ?? 0;
          const end = ScratchGestureCurves.end(strokes);
          const click = first * 0.12;

          return [[0, first / 2 - click], [first / 2 + click, first + (end - first) / 2 - click], [first + (end - first) / 2 + click, end]];
        });
      case "scribble":
        return ScratchGestureCurves.played(
          ScratchGestureCurves.strokes(length, hand, Array.from({ length: 8 }, (_, index) => (index % 2 === 0 ? stroke / 5 : -stroke / 5))),
          (strokes) => [[0, ScratchGestureCurves.end(strokes)]],
        );
      case "tear":
        return ScratchGestureCurves.tear(length, stroke, hand);
      default:
        return ScratchGestureCurves.platter(gesture, length, hand);
    }
  }

  private static strokes(length: number, hand: number, distances: readonly number[]): ScratchStroke[]
  {
    const duration = length / distances.length / Math.max(1, hand);
    const reach = Math.min(1, hand);

    return distances.map((distance) => ({ distance: distance * reach, duration }));
  }

  private static tear(length: number, stroke: number, hand: number): { motion: ScratchPoint[]; fader: ScratchPoint[] }
  {
    const scale = 1 / Math.max(1, hand);
    const reach = Math.min(1, hand);

    const strokes: Array<ScratchStroke | null> = [
      { distance: stroke * reach, duration: (length / 2) * scale },
      { distance: (-stroke / 2) * reach, duration: (length / 5) * scale },
      null,
      { distance: (-stroke / 2) * reach, duration: (length / 5) * scale },
    ];

    const pause = (length / 10) * scale;
    const motion: ScratchPoint[] = [];
    let at = 0;

    for (const part of strokes) {
      if (part === null) {
        at += pause;
        continue;
      }

      motion.push(...ScratchGestureCurves.strokePoints(part, at));
      at += part.duration;
    }

    return { motion, fader: ScratchGestureCurves.fader([[0, at]]) };
  }

  private static platter(gesture: ScratchGesture, length: number, hand: number): { motion: ScratchPoint[]; fader: ScratchPoint[] }
  {
    const open = ScratchGestureCurves.fader([[0, length]]);

    switch (gesture) {
      case "backspin":
        return { motion: [{ at: 0, value: 1 }, { at: length * 0.04, value: -8 * hand }, { at: length, value: 0 }], fader: open };
      case "tapestop":
        return { motion: Array.from({ length: 9 }, (_, index) => ({ at: (length * index) / 8, value: Math.pow(1 - index / 8, 1.5) })), fader: open };
      case "rewind":
        return {
          motion: [{ at: 0, value: 0 }, { at: length * 0.5, value: -6 * hand }, { at: length * 0.9, value: -6 * hand }, { at: length, value: 0 }],
          fader: ScratchGestureCurves.fader([[0, length * 0.95]]),
        };
      case "spinup":
        return { motion: [{ at: 0, value: 0 }, { at: length * 0.6, value: 1 }, { at: length, value: 1 }], fader: open };
      default:
        return { motion: [{ at: 0, value: 1 }, { at: length, value: 1 }], fader: open };
    }
  }

  private static played(strokes: readonly ScratchStroke[], windows: (strokes: readonly ScratchStroke[]) => ReadonlyArray<readonly [number, number]>): { motion: ScratchPoint[]; fader: ScratchPoint[] }
  {
    const motion: ScratchPoint[] = [];
    let at = 0;

    for (const stroke of strokes) {
      motion.push(...ScratchGestureCurves.strokePoints(stroke, at));
      at += stroke.duration;
    }

    return { motion, fader: ScratchGestureCurves.fader(windows(strokes)) };
  }

  private static strokePoints(stroke: ScratchStroke, at: number): ScratchPoint[]
  {
    const peak = (2 * stroke.distance) / stroke.duration;

    return [{ at, value: 0 }, { at: at + stroke.duration / 2, value: peak }, { at: at + stroke.duration, value: 0 }];
  }

  private static end(strokes: readonly ScratchStroke[]): number
  {
    return strokes.reduce((sum, stroke) => sum + stroke.duration, 0);
  }

  private static fader(windows: ReadonlyArray<readonly [number, number]>): ScratchPoint[]
  {
    return windows.flatMap(([start, end]) => {
      const ramp = Math.min(SCRATCH_FADER_RAMP_SECONDS, Math.max(0, end - start) / 2);

      return [{ at: start, value: 0 }, { at: start + ramp, value: 1 }, { at: end - ramp, value: 1 }, { at: end, value: 0 }];
    });
  }

  private static lowestTravel(motion: ReadonlyArray<ScratchPoint>): number
  {
    let lowest = 0;

    for (let index = 1; index <= motion.length; index += 1) {
      lowest = Math.min(lowest, ScratchGestureCurves.travel(motion.slice(0, index)));
    }

    return lowest;
  }
}
