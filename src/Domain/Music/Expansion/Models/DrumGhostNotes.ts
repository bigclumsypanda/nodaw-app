import { GHOST_VELOCITY_SCALE } from "../Config/DrumLanes";
import { GHOST_WEIGHTS, SIXTEENTHS_PER_BEAT } from "../Config/DrumPerformanceData";
import { SIXTEENTH_TICKS } from "../Config/GrooveTemplatesData";
import type { DrumHit } from "../Types/DrumHit";
import { DeterministicRandom } from "./DeterministicRandom";

export class DrumGhostNotes
{
  static forBar(input: { bar: number; amount: number; barTicks: number; velocity: number; namespace: string; occupied: ReadonlySet<number> }): DrumHit[]
  {
    if (input.amount <= 0) {
      return [];
    }

    const hits: DrumHit[] = [];
    const steps = Math.floor(input.barTicks / SIXTEENTH_TICKS);

    for (let step = 0; step < steps; step += 1) {
      if (step % SIXTEENTHS_PER_BEAT === 0 || input.occupied.has(step)) {
        continue;
      }

      const key = `${input.namespace}:ghost:${input.bar}:${step}`;

      if (DeterministicRandom.valueForKey(key) >= input.amount * DrumGhostNotes.weight(step)) {
        continue;
      }

      hits.push({
        lane: "s:ghost",
        bar: input.bar,
        offsetInBar: step * SIXTEENTH_TICKS,
        velocity: Math.max(1, Math.round(input.velocity * GHOST_VELOCITY_SCALE)),
        key,
        ornament: null,
      });
    }

    return hits;
  }

  private static weight(step: number): number
  {
    const beat = Math.floor(step / SIXTEENTHS_PER_BEAT);
    const within = step % SIXTEENTHS_PER_BEAT;

    if (within === SIXTEENTHS_PER_BEAT - 1 && (beat + 1) % 2 === 1) {
      return GHOST_WEIGHTS.beforeBackbeat;
    }

    if (within === 1 && beat % 2 === 1) {
      return GHOST_WEIGHTS.afterBackbeat;
    }

    return within === 2 ? GHOST_WEIGHTS.offBeat : GHOST_WEIGHTS.other;
  }
}
