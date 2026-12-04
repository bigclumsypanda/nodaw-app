import type { ClipExpandInput } from "../../Expansion/Types/ClipExpansion";
import type { ControlPoint } from "../../Expansion/Types/ControlPoint";
import type { NoteEvent } from "../../Expansion/Types/PerformedTypes";
import type { PhrasingSettings } from "../../Expansion/Types/PhrasingSettings";
import { CONTROL_MIN_CHANGE, CONTROL_STEP_MS, EXPRESSION_RANGE, SWELL, VIBRATO } from "../Config/PhrasingData";
import { PhraseArc } from "./PhraseArc";

export class PerformanceCurveWriter
{
  static expression(notes: readonly NoteEvent[], phrases: readonly number[][], input: ClipExpandInput, settings: PhrasingSettings): ControlPoint[]
  {
    const step = Math.max(1, Math.ceil(CONTROL_STEP_MS * PerformanceCurveWriter.ticksPerMs(input)));
    const swellTicks = SWELL.ms * PerformanceCurveWriter.ticksPerMs(input);
    const points: ControlPoint[] = [];
    let last = -1;

    for (const phrase of phrases) {
      const members = phrase.flatMap((index) => notes[index] ?? []);
      const start = Math.min(...members.map((note) => note.onsetTick));
      const end = Math.max(...members.map((note) => note.onsetTick + note.durationTicks));
      const swells = members.filter((note) => note.durationTicks / PerformanceCurveWriter.ticksPerMs(input) >= SWELL.minNoteMs).map((note) => note.onsetTick);
      const times = [...new Set([...Array.from({ length: Math.ceil((end - start) / step) }, (_, index) => start + index * step), ...swells])].sort((a, b) => a - b);
      let swell = 0;

      for (const tick of times) {
        while (swell + 1 < swells.length && (swells[swell + 1] ?? Number.POSITIVE_INFINITY) <= tick) {
          swell += 1;
        }

        const onset = swells[swell];
        const progress = onset === undefined || onset > tick ? 1 : Math.min(1, (tick - onset) / Math.max(1, swellTicks));
        const arc = EXPRESSION_RANGE.low + (EXPRESSION_RANGE.high - EXPRESSION_RANGE.low) * PhraseArc.at(settings.shape, (tick - start) / Math.max(1, end - start));
        const exact = arc * (SWELL.from + (1 - SWELL.from) * progress);
        const value = Math.round(exact);

        const due = points.length === 0 || tick - (points.at(-1)?.tick ?? 0) >= step;

        if (value !== last && (tick === onset || tick === start || (due && Math.abs(value - last) >= CONTROL_MIN_CHANGE))) {
          points.push({ tick, controller: 11, value, exact });
          last = value;
        }
      }
    }

    return points;
  }

  static vibrato(notes: readonly NoteEvent[], input: ClipExpandInput, depth: number): ControlPoint[]
  {
    const ticksPerMs = PerformanceCurveWriter.ticksPerMs(input);
    const step = Math.max(1, Math.ceil(CONTROL_STEP_MS * ticksPerMs));
    const peak = Math.round(127 * Math.max(0, Math.min(1, depth)));
    const points: ControlPoint[] = [];

    if (peak === 0) {
      return points;
    }

    for (const note of [...notes].sort((left, right) => left.onsetTick - right.onsetTick)) {
      if (note.durationTicks / ticksPerMs < VIBRATO.minNoteMs) {
        continue;
      }

      const from = note.onsetTick + Math.round(VIBRATO.delayMs * ticksPerMs);
      const rise = Math.max(step, Math.round(VIBRATO.riseMs * ticksPerMs));
      const end = note.onsetTick + note.durationTicks;
      let last = 0;

      for (let index = 1; index <= VIBRATO.riseSteps; index += 1) {
        const tick = from + Math.round((rise * (index - 1)) / (VIBRATO.riseSteps - 1));
        const value = Math.round((peak * index) / VIBRATO.riseSteps);

        if (tick < end && value !== last) {
          points.push({ tick, controller: 1, value });
          last = value;
        }
      }

      if (last !== 0) {
        points.push({ tick: end, controller: 1, value: 0 });
      }
    }

    return points;
  }

  private static ticksPerMs(input: ClipExpandInput): number
  {
    return (input.tempo / 60_000) * 960;
  }
}
