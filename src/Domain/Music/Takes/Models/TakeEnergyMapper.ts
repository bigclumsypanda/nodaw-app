import { TAKE_ENERGY } from "../Config/TakeEnergyConfig";
import { TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeEnergyMap } from "../Interfaces/TakeEnergyMap";
import type { TakeSection } from "../Interfaces/TakeSection";
import type { TakeBarGrid } from "./TakeBarGrid";
import { TakeEnergyMeter } from "./TakeEnergyMeter";

export class TakeEnergyMapper
{
  static map(analysis: TakeAnalysis, grid: TakeBarGrid, sections: readonly TakeSection[]): TakeEnergyMap
  {
    const meter = new TakeEnergyMeter(analysis);
    const seen = new Map<string, number>();

    const entries = sections.map((section) => {
      const from = section.startBar - 1;
      const span = grid.span(from, from + section.bars);
      const occurrence = (seen.get(section.name) ?? 0) + 1;
      const sungBars = analysis.bars.slice(from, from + section.bars).filter((bar) => bar.vocals >= TAKE_SKETCH.vocalBar).length;
      const notes = analysis.notes.vocals.filter((note) => note.start >= span.start && note.start < span.end);
      const beatSeconds = (span.end - span.start) / Math.max(1, section.bars * analysis.grid.beatsPerBar);

      seen.set(section.name, occurrence);

      return {
        section,
        occurrence,
        energy: meter.measure([span]),
        sungBars,
        notesPerBar: sungBars === 0 ? null : Math.round((notes.length / sungBars) * 10) / 10,
        heldShare: notes.length === 0 ? null : notes.filter((note) => note.end - note.start >= TAKE_ENERGY.heldBeats * beatSeconds * 0.9).length / notes.length,
      };
    });

    const onsets = analysis.bars.map((bar) => bar.onsetDensity).sort((left, right) => left - right);

    return {
      sections: entries,
      bars: grid.bars.map((bar) => meter.measure([bar])),
      voice: meter.voice(),
      onsets: Math.round((onsets[Math.floor(onsets.length / 2)] ?? 0) * 10) / 10,
      units: meter.intensityUnits(),
    };
  }
}
