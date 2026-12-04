import type { ClipExpandInput } from "../../Expansion/Types/ClipExpansion";
import type { ControlPoint } from "../../Expansion/Types/ControlPoint";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { PhrasingSettings } from "../../Expansion/Types/PhrasingSettings";
import { PEDAL_TIMING } from "../Config/PhrasingData";

export class HarmonicPedal
{
  static points(notes: readonly NoteEvent[], input: ClipExpandInput, mode: PhrasingSettings["pedal"]): ControlPoint[]
  {
    if (mode === "off" || notes.length === 0) {
      return [];
    }

    const first = Math.min(...notes.map((note) => note.onsetTick));
    const last = Math.max(...notes.map((note) => note.onsetTick + note.durationTicks));

    if (mode === "hold") {
      return [{ tick: first, controller: 64, value: 127 }, { tick: last, controller: 64, value: 0 }];
    }

    const ticksPerMs = (input.tempo / 60_000) * 960;
    const down = Math.round(PEDAL_TIMING.downMs * ticksPerMs);
    const up = Math.round(PEDAL_TIMING.upMs * ticksPerMs);
    const points: ControlPoint[] = [];

    for (const [start, end] of HarmonicPedal.segments(input, first, last)) {
      const struck = notes.filter((note) => note.onsetTick >= start && note.onsetTick < end);

      if (struck.length === 0) {
        continue;
      }

      const pressed = Math.min(...struck.map((note) => note.onsetTick)) + down;
      const lifted = end === last ? last : end - up;

      if (lifted > pressed) {
        points.push({ tick: pressed, controller: 64, value: 127 }, { tick: lifted, controller: 64, value: 0 });
      }
    }

    return points;
  }

  private static segments(input: ClipExpandInput, first: number, last: number): Array<[number, number]>
  {
    const segments: Array<[number, number]> = [];
    let start: number | null = null;
    let symbol: string | null = null;

    for (let bar = 0; bar <= input.bars; bar += 1) {
      const tick = input.startTick + bar * input.barTicks;
      const harmony = input.harmonies[bar];
      const next = bar === input.bars || harmony === undefined || harmony.noChord ? null : harmony.symbol;

      if (next === symbol && bar < input.bars) {
        continue;
      }

      if (start !== null && symbol !== null) {
        segments.push([Math.max(start, first), Math.min(tick, last)]);
      }

      start = tick;
      symbol = next;
    }

    return segments.filter(([from, to]) => to > from);
  }
}
