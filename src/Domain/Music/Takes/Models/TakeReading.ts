import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeMetadata } from "../Interfaces/TakeMetadata";
import type { TakeSketchFacts } from "../Types/TakeSketchFacts";
import { TakePitchSpeller } from "./TakePitchSpeller";
import { TakeRegrid } from "./TakeRegrid";

export class TakeReading
{
  static of(analysis: TakeAnalysis, metadata: TakeMetadata | null): { readonly analysis: TakeAnalysis; readonly facts: TakeSketchFacts }
  {
    const retimed = metadata?.tempo === null || metadata?.tempo === undefined ? null : TakeRegrid.retempo(analysis, metadata.tempo);
    const meter = TakeReading.meter(retimed ?? analysis, metadata);
    const tempoNote = retimed === null ? null : `The analysis heard ${Math.round(analysis.grid.tempo)} BPM; its beats are counted at the metadata's ${Math.round(retimed.grid.tempo)}.`;
    const note = [tempoNote, meter.note].filter((text) => text !== null).join(" ");

    return { analysis: meter.analysis, facts: TakeReading.facts(meter.analysis, metadata, note === "" ? null : note) };
  }

  private static meter(analysis: TakeAnalysis, metadata: TakeMetadata | null): { readonly analysis: TakeAnalysis; readonly note: string | null }
  {
    const written = metadata?.meter ?? null;
    const heard = `${analysis.grid.beatsPerBar}/${analysis.grid.beatUnit === 8 ? 8 : 4}`;

    if (written === null || `${written.beatsPerBar}/${written.beatUnit}` === heard) {
      return { analysis, note: null };
    }

    const regrouped = TakeRegrid.apply(analysis, written);

    if (regrouped === null) {
      return { analysis, note: `The metadata's ${written.beatsPerBar}/${written.beatUnit} does not fit the beats heard; the sketch keeps ${heard}.` };
    }

    return { analysis: regrouped, note: `The analysis heard ${heard}; the bars are regrouped to the metadata's ${written.beatsPerBar}/${written.beatUnit}.` };
  }

  private static facts(analysis: TakeAnalysis, metadata: TakeMetadata | null, meterNote: string | null): TakeSketchFacts
  {
    const key = metadata?.key ?? { tonic: analysis.key.tonic, mode: TakePitchSpeller.isMinorMode(analysis.key.mode) ? "minor" : "major" };
    const tempo = metadata?.tempo ?? analysis.grid.tempo;

    const meterApplied = metadata?.meter !== null && metadata?.meter !== undefined
      && `${metadata.meter.beatsPerBar}/${metadata.meter.beatUnit}` === `${analysis.grid.beatsPerBar}/${analysis.grid.beatUnit}`;

    return {
      tempo: Math.round(tempo * 10) / 10,
      key,
      meter: `${analysis.grid.beatsPerBar}/${analysis.grid.beatUnit === 8 ? 8 : 4}`,
      fromMetadata: [metadata?.tempo !== null && metadata?.tempo !== undefined ? "tempo" : null, metadata?.key !== null && metadata?.key !== undefined ? "key" : null, meterApplied ? "meter" : null]
        .filter((field) => field !== null),
      meterNote,
      feel: TakeReading.feel(analysis),
    };
  }

  private static feel(analysis: TakeAnalysis): string | null
  {
    const beats = analysis.grid.beats;
    const onsets = [...analysis.drums.map((hit) => hit.time), ...analysis.notes.bass.map((note) => note.start)];

    if (beats.length < 8 || onsets.length < 32 || analysis.grid.beatUnit === 8) {
      return null;
    }

    let straight = 0;
    let triplet = 0;
    let counted = 0;

    for (const time of onsets) {
      const index = beats.findIndex((beat, at) => beat <= time && time < (beats[at + 1] ?? Infinity));
      const beat = beats[index];
      const next = beats[index + 1];

      if (beat === undefined || next === undefined) {
        continue;
      }

      const phase = (time - beat) / (next - beat);

      straight += Math.abs(phase * 4 - Math.round(phase * 4)) / 4;
      triplet += Math.abs(phase * 3 - Math.round(phase * 3)) / 3;
      counted += 1;
    }

    return counted > 0 && triplet < 0.6 * straight ? "swing8" : null;
  }
}
