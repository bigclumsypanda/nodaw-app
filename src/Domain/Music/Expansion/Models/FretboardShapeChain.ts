import type { BarHarmony } from "../../Expansion/Types/ClipExpansion";
import { FretboardVoicer } from "../../Theory/Models/FretboardVoicer";
import { MidiPitch } from "../../Theory/Models/MidiPitch";
import type { FretboardVoicing } from "../../Theory/Types/FretboardVoicing";

export class FretboardShapeChain
{
  private previous: FretboardVoicing | null = null;

  private symbol: string | null = null;

  private readonly tuning: readonly number[];

  constructor(tuning: readonly number[])
  {
    this.tuning = tuning;
  }

  shape(harmony: BarHarmony | undefined): FretboardVoicing | null
  {
    if (harmony === undefined || harmony.noChord || harmony.chord === null) {
      return null;
    }

    if (harmony.symbol !== this.symbol) {
      this.symbol = harmony.symbol;
      this.previous = FretboardVoicer.voice(harmony.chord, this.tuning, this.previous) ?? this.previous;
    }

    return this.previous;
  }

  static pitchClasses(harmony: BarHarmony | undefined): ReadonlySet<number>
  {
    const chord = harmony?.chord ?? null;

    if (chord === null) {
      return new Set();
    }

    return new Set([...chord.intervals.map((interval) => MidiPitch.pc(chord.rootPc + interval)), ...(chord.bassPc === null ? [] : [chord.bassPc])]);
  }
}
