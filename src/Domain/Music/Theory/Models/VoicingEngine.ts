import { MidiPitch } from "../../Theory/Models/MidiPitch";
import type { VoicingName } from "../../Theory/Types/TheoryTypes";

export class VoicingEngine
{
  static voice(tones: ReadonlyArray<number>, previous: ReadonlyArray<number> | null, voicing: VoicingName, bassPc: number | null): number[]
  {
    if (tones.length === 0) {
      return [];
    }

    if (previous === null) {
      return VoicingEngine.shape([...tones], voicing, bassPc);
    }

    let best: number[] | null = null;
    let bestCost = Number.POSITIVE_INFINITY;

    for (const candidate of VoicingEngine.inversions(tones, previous)) {
      const shaped = VoicingEngine.shape(candidate, voicing, bassPc);
      const cost = VoicingEngine.movementCost(shaped, previous);

      if (cost < bestCost) {
        bestCost = cost;
        best = shaped;
      }
    }

    return best ?? VoicingEngine.shape([...tones], voicing, bassPc);
  }

  private static *inversions(tones: ReadonlyArray<number>, previous: ReadonlyArray<number>): Generator<number[]>
  {
    const sorted = [...tones].sort((a, b) => a - b);
    const anchor = previous[0] ?? sorted[0] ?? 60;

    for (let rotation = 0; rotation < sorted.length; rotation += 1) {
      const rotated = VoicingEngine.rotate(sorted, rotation);

      for (let octave = -1; octave <= 1; octave += 1) {
        const shifted = rotated.map((m) => m + octave * 12);

        if (Math.abs((shifted[0] ?? 0) - anchor) <= 12) {
          yield shifted;
        }
      }
    }
  }

  private static rotate(sorted: number[], rotation: number): number[]
  {
    const out = [...sorted];

    for (let i = 0; i < rotation; i += 1) {
      const first = out.shift();

      if (first !== undefined) {
        out.push(first + 12);
      }
    }

    return out;
  }

  private static shape(tones: number[], voicing: VoicingName, bassPc: number | null): number[]
  {
    const sorted = [...tones].sort((a, b) => a - b);

    if (voicing === "spread") {
      for (let i = 1; i < sorted.length; i += 2) {
        sorted[i] = (sorted[i] ?? 0) + 12;
      }
    }

    if (voicing === "drop2" && sorted.length >= 2) {
      const top = sorted.length - 1;
      const second = top - 1;
      sorted[second] = (sorted[second] ?? 0) - 12;
      sorted.sort((a, b) => a - b);
    }

    if (bassPc !== null) {
      VoicingEngine.pinBass(sorted, bassPc);
    }

    return sorted;
  }

  private static pinBass(sorted: number[], bassPc: number): void
  {
    let bestIndex = -1;
    let bestDist = Number.POSITIVE_INFINITY;

    for (let i = 0; i < sorted.length; i += 1) {
      const dist = Math.abs(MidiPitch.pc(sorted[i] ?? 0) - bassPc);

      if (dist < bestDist) {
        bestDist = dist;
        bestIndex = i;
      }
    }

    if (bestIndex !== -1) {
      sorted.splice(bestIndex, 1);
    }

    const lowest = sorted[0] ?? 60;
    let bass = (2 + 1) * 12 + bassPc;

    while (bass + 12 < lowest && bass + 12 <= 52) {
      bass += 12;
    }

    sorted.unshift(bass);
  }

  private static movementCost(candidate: ReadonlyArray<number>, previous: ReadonlyArray<number>): number
  {
    const len = Math.min(candidate.length, previous.length);
    let cost = Math.abs(candidate.length - previous.length) * 12;

    for (let i = 0; i < len; i += 1) {
      cost += Math.abs((candidate[i] ?? 0) - (previous[i] ?? 0));
    }

    return cost;
  }
}
