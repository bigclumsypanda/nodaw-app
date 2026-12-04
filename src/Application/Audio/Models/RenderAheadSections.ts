import {
  RENDER_AHEAD_MAX_SECTIONS,
  RENDER_AHEAD_MIN_SECTION_FRAMES,
  RENDER_AHEAD_PRE_ROLL_FRAMES,
  RENDER_AHEAD_RELEASE_GUARD_FRAMES,
  RENDER_AHEAD_SUSTAIN_CONTROLLER,
  RENDER_AHEAD_SUSTAIN_DOWN,
} from "../Config/RenderAheadConfig";
import type { PlanEvent } from "../Types/PlanEvent";

export class RenderAheadSections
{
  static cut(boundaries: readonly number[], events: readonly PlanEvent[], duration: number, struck = false): { readonly from: number; readonly to: number }[]
  {
    return RenderAheadSections.sections(struck ? [...boundaries] : RenderAheadSections.quiet(boundaries, events), duration);
  }

  private static sections(boundaries: readonly number[], duration: number): { readonly from: number; readonly to: number }[]
  {
    const starts = [...new Set(boundaries.map((frame) => Math.round(frame)))].filter((frame) => frame > 0 && frame < duration).sort((left, right) => left - right);
    const cuts: number[] = [0];

    for (const start of starts) {
      if (start - (cuts.at(-1) ?? 0) >= RENDER_AHEAD_MIN_SECTION_FRAMES && duration - start >= RENDER_AHEAD_MIN_SECTION_FRAMES && cuts.length < RENDER_AHEAD_MAX_SECTIONS) {
        cuts.push(start);
      }
    }

    return cuts.map((from, index) => ({ from, to: cuts[index + 1] ?? duration }));
  }

  private static quiet(boundaries: readonly number[], events: readonly PlanEvent[]): number[]
  {
    const sounding: { from: number; to: number }[] = [];
    const notes = new Map<number, number>();
    let pedal: number | null = null;

    for (const event of events) {
      const kind = event.kind;

      if (kind.kind === "noteOn") {
        notes.set(kind.id, event.frame);
      } else if (kind.kind === "noteOff" && notes.has(kind.id)) {
        sounding.push({ from: notes.get(kind.id) ?? event.frame, to: event.frame });
        notes.delete(kind.id);
      } else if (kind.kind === "control" && kind.controller === RENDER_AHEAD_SUSTAIN_CONTROLLER) {
        if (kind.value >= RENDER_AHEAD_SUSTAIN_DOWN && pedal === null) {
          pedal = event.frame;
        } else if (kind.value < RENDER_AHEAD_SUSTAIN_DOWN && pedal !== null) {
          sounding.push({ from: pedal, to: event.frame });
          pedal = null;
        }
      }
    }

    for (const from of [...notes.values(), ...(pedal === null ? [] : [pedal])]) {
      sounding.push({ from, to: Number.POSITIVE_INFINITY });
    }

    return boundaries.filter((boundary) => {
      const from = boundary - RENDER_AHEAD_PRE_ROLL_FRAMES - RENDER_AHEAD_RELEASE_GUARD_FRAMES;

      return !sounding.some((span) => span.from < boundary && span.to > from);
    });
  }
}
