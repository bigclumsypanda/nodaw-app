import { FRET_SPAN, MAX_BASE_FRET, MIN_CHORD_STRINGS, OPEN_STRING_MAX_BASE_FRET } from "../Config/StringTunings";
import type { FretboardVoicing } from "../Types/FretboardVoicing";
import type { ResolvedChord } from "../Types/TheoryTypes";
import { MidiPitch } from "./MidiPitch";

export class FretboardVoicer
{
  private static readonly CACHE = new Map<string, FretboardVoicing | null>();

  private static readonly CACHE_LIMIT = 1_024;

  static voice(chord: ResolvedChord, tuning: readonly number[], previous: FretboardVoicing | null): FretboardVoicing | null
  {
    const key = `${chord.rootPc}:${chord.intervals.join(",")}:${chord.bassPc ?? "-"}|${tuning.join(",")}|${previous === null ? "-" : `${previous.strings.join(",")}/${previous.frets.join(",")}`}`;
    const cached = FretboardVoicer.CACHE.get(key);

    if (cached !== undefined) {
      return cached;
    }

    const shape = FretboardVoicer.search(chord, tuning, previous);

    if (FretboardVoicer.CACHE.size >= FretboardVoicer.CACHE_LIMIT) {
      FretboardVoicer.CACHE.clear();
    }

    FretboardVoicer.CACHE.set(key, shape);

    return shape;
  }

  private static search(chord: ResolvedChord, tuning: readonly number[], previous: FretboardVoicing | null): FretboardVoicing | null
  {
    const tones = FretboardVoicer.tones(chord);
    let best: FretboardVoicing | null = null;
    let bestCost = Number.POSITIVE_INFINITY;

    for (let base = 0; base <= MAX_BASE_FRET; base += 1) {
      const window = FretboardVoicer.window(base);

      for (let low = 0; low <= tuning.length - MIN_CHORD_STRINGS; low += 1) {
        for (const bassFret of window) {
          if (MidiPitch.pc((tuning[low] ?? 0) + bassFret) !== tones.bass) {
            continue;
          }

          FretboardVoicer.strings(tuning, window, tones.all, low + 1, [bassFret], (frets) => {
            const cost = FretboardVoicer.cost(tuning, low, frets, tones, base, previous);

            if (cost < bestCost) {
              bestCost = cost;
              best = FretboardVoicer.shape(tuning, low, frets);
            }
          });
        }
      }
    }

    return best;
  }

  private static window(base: number): number[]
  {
    const frets = Array.from({ length: FRET_SPAN }, (_, index) => base + index).filter((fret) => fret > 0);

    return base <= OPEN_STRING_MAX_BASE_FRET ? [0, ...frets] : frets;
  }

  private static strings(tuning: readonly number[], window: readonly number[], pcs: ReadonlySet<number>, string: number, frets: number[], visit: (frets: readonly number[]) => void): void
  {
    if (string >= tuning.length) {
      visit(frets);

      return;
    }

    for (const fret of [...window.filter((candidate) => pcs.has(MidiPitch.pc((tuning[string] ?? 0) + candidate))), -1]) {
      frets.push(fret);
      FretboardVoicer.strings(tuning, window, pcs, string + 1, frets, visit);
      frets.pop();
    }
  }

  private static cost(
    tuning: readonly number[],
    low: number,
    frets: readonly number[],
    tones: { readonly required: ReadonlySet<number>; readonly optional: ReadonlySet<number>; readonly third: number | null },
    base: number,
    previous: FretboardVoicing | null,
  ): number
  {
    const sounding = frets.flatMap((fret, index) => (fret < 0 ? [] : [{ fret, midi: (tuning[low + index] ?? 0) + fret }]));
    const fretted = sounding.filter((note) => note.fret > 0).map((note) => note.fret);

    const opens = sounding.length - fretted.length;

    if (sounding.length < MIN_CHORD_STRINGS || !FretboardVoicer.fingerable(frets)) {
      return Number.POSITIVE_INFINITY;
    }

    const pcs = sounding.map((note) => MidiPitch.pc(note.midi));
    const top = frets.reduce((last, fret, index) => (fret < 0 ? last : index), 0);
    const interiorMutes = frets.slice(0, top).filter((fret) => fret < 0).length;
    const topMutes = frets.length - 1 - top;
    const unisons = sounding.length - new Set(sounding.map((note) => note.midi)).size;
    const thirds = tones.third === null ? 0 : Math.max(0, pcs.filter((pc) => pc === tones.third).length - 1);
    const stretch = fretted.length > 0 && Math.max(...fretted) > 3 ? opens * 3 : 0;
    let cost = interiorMutes * 10 + topMutes + unisons * 6 + thirds + (tuning.length - sounding.length) + low + stretch;

    for (const pc of tones.required) {
      cost += pcs.includes(pc) ? 0 : 50;
    }

    for (const pc of tones.optional) {
      cost += pcs.includes(pc) ? 0 : 3;
    }

    cost += fretted.length === 0 ? 0 : base * 0.6;
    cost -= opens * 1.5;

    if (previous !== null && previous.frets.length > 0 && fretted.length > 0) {
      const average = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
      const previousFretted = previous.frets.filter((fret) => fret > 0);

      cost += previousFretted.length === 0 ? 0 : Math.abs(average(fretted) - average(previousFretted)) * 0.8;
    }

    return cost;
  }

  private static fingerable(frets: readonly number[]): boolean
  {
    const fretted = frets.filter((fret) => fret > 0);

    if (fretted.length === 0) {
      return true;
    }

    const lowest = Math.min(...fretted);
    const first = frets.indexOf(lowest);
    const last = frets.lastIndexOf(lowest);
    const barred = frets.slice(first, last + 1);

    if (last > first + 1 && barred.some((fret) => fret === 0)) {
      return false;
    }

    return fretted.length <= 4 || (!barred.includes(0) && 1 + fretted.filter((fret) => fret > lowest).length <= 4 && !frets.slice(first).includes(0));
  }

  private static shape(tuning: readonly number[], low: number, frets: readonly number[]): FretboardVoicing
  {
    const strings: number[] = [];
    const sounding: number[] = [];
    const midis: number[] = [];

    frets.forEach((fret, index) => {
      if (fret >= 0) {
        strings.push(low + index);
        sounding.push(fret);
        midis.push((tuning[low + index] ?? 0) + fret);
      }
    });

    return { midis, strings, frets: sounding };
  }

  private static tones(chord: ResolvedChord): { bass: number; all: ReadonlySet<number>; required: ReadonlySet<number>; optional: ReadonlySet<number>; third: number | null }
  {
    const bass = chord.bassPc ?? chord.rootPc;
    const required = new Set<number>([bass, chord.rootPc]);
    const optional = new Set<number>();
    let third: number | null = null;

    for (const interval of chord.intervals) {
      const pc = MidiPitch.pc(chord.rootPc + interval);

      if (interval === 7 || interval > 12) {
        optional.add(pc);
      } else {
        required.add(pc);
      }

      if (interval === 3 || interval === 4) {
        third = pc;
      }
    }

    for (const pc of required) {
      optional.delete(pc);
    }

    return { bass, all: new Set([...required, ...optional]), required, optional, third };
  }
}
