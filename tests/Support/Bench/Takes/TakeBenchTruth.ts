import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { TakePitchSpeller } from "@/Domain/Music/Takes/Models/TakePitchSpeller";
import { ChordResolver } from "@/Domain/Music/Theory/Models/ChordResolver";
import { MidiPitch } from "@/Domain/Music/Theory/Models/MidiPitch";

import { TAKE_BENCH_SNARE_LANES } from "./Config/TakeBenchConfig";
import type { TakeBenchChord } from "./TakeBenchChord";

export class TakeBenchTruth
{
  readonly tempo: number;
  readonly beatsPerBar: number;
  readonly beatUnit: number;
  readonly tonic: number;
  readonly minor: boolean;
  readonly barSeconds: number;
  readonly bars: number;
  readonly chords: readonly (TakeBenchChord | null)[];
  readonly boundaries: readonly number[];
  readonly kicks: readonly number[];
  readonly snares: readonly number[];

  constructor(text: string)
  {
    const score = ScoreParser.parse({ text });
    const header = score.header;
    const performed = ExpansionEngine.expand(score);
    const tonic = MidiPitch.tonicPc(header.keyTonic) ?? 0;

    this.tempo = header.tempo;
    this.beatsPerBar = header.meterNum;
    this.beatUnit = header.meterDen;
    this.tonic = tonic;
    this.minor = TakePitchSpeller.isMinorMode(header.keyMode);
    this.barSeconds = (header.meterNum * (4 / header.meterDen) * 60) / header.tempo;

    this.chords = score.form.flatMap((entry) => {
      const line = score.chords.find((chords) => chords.section === entry.section && chords.variant === entry.variant)
        ?? score.chords.find((chords) => chords.section === entry.section && chords.variant === null);

      return Array.from({ length: entry.bars }, (_, bar) => TakeBenchTruth.chord(line?.symbols[bar % line.symbols.length] ?? "NC", tonic));
    });

    this.bars = this.chords.length;
    this.boundaries = score.form.slice(0, -1).map((_, index) => score.form.slice(0, index + 1).reduce((sum, entry) => sum + entry.bars, 0));

    const drums = new Set(score.tracks.filter((track) => track.role === "drums").map((track) => track.name));
    const seconds = (tick: number): number => (tick / performed.ticksPerQuarter) * (60 / performed.tempo);
    const hits = performed.events.filter((event) => event.kind === "note" && event.drumLane !== undefined && drums.has(event.source.track));

    this.kicks = hits.filter((event) => event.kind === "note" && event.drumLane === "k").map((event) => seconds(event.onsetTick)).sort((left, right) => left - right);
    this.snares = hits.filter((event) => event.kind === "note" && TAKE_BENCH_SNARE_LANES.has(event.drumLane ?? "")).map((event) => seconds(event.onsetTick)).sort((left, right) => left - right);
  }

  private static chord(symbol: string, tonic: number): TakeBenchChord | null
  {
    if (ChordResolver.isNoChord(symbol)) {
      return null;
    }

    const resolved = ChordResolver.resolveRoman(symbol, tonic) ?? ChordResolver.resolveSymbol(symbol);

    if (resolved === null) {
      return null;
    }

    const third = resolved.intervals.find((interval) => interval === 3 || interval === 4) ?? null;

    return { root: resolved.rootPc, third };
  }
}
