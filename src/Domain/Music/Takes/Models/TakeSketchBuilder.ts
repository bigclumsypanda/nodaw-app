import { TAKE_LEAD, TAKE_PLACEHOLDER_SOUNDS, TAKE_TRACK_MACROS, TAKE_TRACK_SPACE } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeMetadata } from "../Interfaces/TakeMetadata";
import type { TakeSection } from "../Interfaces/TakeSection";
import type { TakeSketch } from "../Interfaces/TakeSketch";
import type { TakeBarChord } from "../Types/TakeBarChord";
import type { TakeLead } from "../Types/TakeLead";
import type { TakeSketchFacts } from "../Types/TakeSketchFacts";
import { TakeBarGrid } from "./TakeBarGrid";
import { TakeBarVectors } from "./TakeBarVectors";
import { TakeCardWriter } from "./TakeCardWriter";
import { TakeDetailsWriter } from "./TakeDetailsWriter";
import { TakeDrumWriter } from "./TakeDrumWriter";
import { TakeEnergyMapper } from "./TakeEnergyMapper";
import { TakeEnergyWriter } from "./TakeEnergyWriter";
import { TakeHarmony } from "./TakeHarmony";
import { TakeLeadPicker } from "./TakeLeadPicker";
import { TakeLineWriter } from "./TakeLineWriter";
import { TakeLyricSections } from "./TakeLyricSections";
import { TakePitchSpeller } from "./TakePitchSpeller";
import { TakeReading } from "./TakeReading";
import { TakeSectionLabeler } from "./TakeSectionLabeler";
import { TakeSegmenter } from "./TakeSegmenter";
import { TakeTextureWriter } from "./TakeTextureWriter";

export class TakeSketchBuilder
{
  static build(input: { readonly name: string; readonly analysis: TakeAnalysis; readonly metadata: TakeMetadata | null }): TakeSketch
  {
    const { metadata } = input;
    const { analysis, facts } = TakeReading.of(input.analysis, metadata);
    const grid = new TakeBarGrid(analysis);
    const chords = TakeHarmony.bars(analysis, grid, facts.key);
    const vectors = TakeBarVectors.of(analysis, chords);

    const heard = TakeSegmenter.segments({
      vectors,
      symbols: chords.map((chord) => chord.symbol),
      vocals: analysis.bars.map((bar) => bar.vocals),
      loudness: analysis.bars.map((bar) => bar.loudness),
    });

    const tagged = TakeLyricSections.place({ analysis, grid, metadata, segments: heard.segments });
    const segments = tagged?.segments ?? heard.segments;
    const structure = tagged?.confidence ?? heard.confidence;
    const lyrics = segments.map((segment) => TakeSketchBuilder.lyricsIn(analysis, grid.span(segment.start, segment.start + segment.bars)));
    const sections = TakeSectionLabeler.label(segments, lyrics, metadata, tagged?.roles ?? null);
    const lead = TakeLeadPicker.pick(analysis);
    const score = TakeSketchBuilder.score({ analysis, facts, grid, chords, sections, lead });
    const confidence = { chords: TakeSketchBuilder.mean(chords.map((chord) => chord.confidence)), structure };
    const details = TakeDetailsWriter.details({ analysis, grid, sections, chords, lead, key: facts.key });
    const energy = TakeEnergyWriter.write(TakeEnergyMapper.map(analysis, grid, sections), facts.key, (time) => grid.barOf(time));
    const parts = TakeCardWriter.parts({ name: input.name, analysis, facts, sections, chords, lyrics, energy, score, lead, confidence, details });
    const sectionStarts = sections.map((section) => analysis.bars[section.startBar - 1]?.start ?? 0);

    return { score, summary: TakeCardWriter.summary(facts, sections), labels: TakeCardWriter.labels(facts), card: parts[0] ?? "", parts, sections, sectionStarts, details, confidence };
  }

  private static score(input: {
    readonly analysis: TakeAnalysis;
    readonly facts: TakeSketchFacts;
    readonly grid: TakeBarGrid;
    readonly chords: readonly TakeBarChord[];
    readonly sections: readonly TakeSection[];
    readonly lead: TakeLead | null;
  }): string
  {
    const { analysis, facts, grid, chords, sections, lead } = input;
    const keysToo = lead?.source !== "other" || lead.confidence < TAKE_LEAD.wholePart;
    const definitions = sections.filter((section, index) => sections.findIndex((other) => other.name === section.name) === index);
    const header = `song tempo=${facts.tempo} key=${TakePitchSpeller.key(facts.key.tonic, facts.key.mode)} meter=${facts.meter} seed=1${facts.feel === null ? "" : ` feel=${facts.feel}`}`;
    const form = `form ${sections.map((section) => `${section.name}:${section.bars}`).join(" ")}`;

    const chordLines = definitions.map((section) =>
      `chords ${section.name}: ${TakeSketchBuilder.loop(chords.slice(section.startBar - 1, section.startBar - 1 + section.bars).map((chord) => chord.symbol)).join(" | ")}`
    );

    const clips: string[] = [];
    const used = new Set<string>();

    for (const section of definitions) {
      const from = section.startBar - 1;
      const to = from + section.bars;
      const drums = TakeDrumWriter.clip(analysis.drums, grid, from, to);
      const bass = TakeLineWriter.clip(analysis.notes.bass, grid, { from, to }, facts.key);
      const keys = keysToo ? TakeTextureWriter.clip(analysis.notes.other, grid, from, to) : null;
      const line = lead === null ? null : TakeLineWriter.clip(lead.notes, grid, { from, to }, facts.key);

      if (drums !== null) {
        used.add("drums");
        clips.push(`drums ${section.name} "${drums.pattern}"${drums.hats === "" ? "" : ` hats="${drums.hats}"`}${drums.fill ? " fill=last" : ""}`);
      }

      if (bass !== null) {
        used.add("bass");
        clips.push(`bass ${section.name} line oct=${bass.octave} "${bass.pattern}"`);
      }

      if (keys !== null) {
        used.add("keys");
        clips.push(`keys ${section.name} ${keys.kind}${keys.params === "" ? "" : ` ${keys.params}`}${keys.pattern === "" ? "" : ` "${keys.pattern}"`}`);
      }

      if (line !== null) {
        used.add("lead");
        clips.push(`lead ${section.name} melody oct=${line.octave} "${line.pattern}"`);
      }
    }

    const tracks = ["drums", "bass", "keys", "lead"].filter((track) => used.has(track));

    return [
      header,
      form,
      ...chordLines,
      ...tracks.map((track) => `track ${track} sound=${TAKE_PLACEHOLDER_SOUNDS[track] ?? "synth/warm-pad"} role=${track}`),
      ...clips,
      ...(tracks.length === 0 ? [] : [`mix ${tracks.map((track) => `${track} space=${TAKE_TRACK_SPACE[track] ?? 0.2}`).join(" ; ")}`]),
      ...tracks.flatMap((track) => TAKE_TRACK_MACROS.map((macro) => macro.replaceAll("{track}", track))),
    ].join("\n");
  }

  private static loop(symbols: readonly string[]): readonly string[]
  {
    const size = [1, 2, 4, 8].find((length) => length < symbols.length && symbols.every((symbol, index) => symbol === symbols[index % length]));

    return size === undefined ? symbols : symbols.slice(0, size);
  }

  private static lyricsIn(analysis: TakeAnalysis, span: { readonly start: number; readonly end: number }): string
  {
    return analysis.lyrics.segments
      .filter((segment) => {
        const middle = (segment.start + segment.end) / 2;

        return middle >= span.start && middle < span.end;
      })
      .map((segment) => segment.text.trim())
      .join(" ");
  }

  private static mean(values: readonly number[]): number
  {
    return values.length === 0 ? 0 : Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 100) / 100;
  }
}
