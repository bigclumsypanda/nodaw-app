import { TAKE_CARD_LANGUAGES, TAKE_SKETCH } from "../Config/TakeSketchConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeSection } from "../Interfaces/TakeSection";
import type { TakeBarChord } from "../Types/TakeBarChord";
import type { TakeEnergyText } from "../Types/TakeEnergyText";
import type { TakeLead } from "../Types/TakeLead";
import type { TakeSketchFacts } from "../Types/TakeSketchFacts";
import { TakeBarBeats } from "./TakeBarBeats";
import { TakePitchSpeller } from "./TakePitchSpeller";
import { TakeTextParts } from "./TakeTextParts";

export class TakeCardWriter
{
  static parts(input: {
    readonly name: string;
    readonly analysis: TakeAnalysis;
    readonly facts: TakeSketchFacts;
    readonly sections: readonly TakeSection[];
    readonly chords: readonly TakeBarChord[];
    readonly lyrics: readonly string[];
    readonly energy: TakeEnergyText;
    readonly score: string;
    readonly lead: TakeLead | null;
    readonly confidence: { readonly chords: number; readonly structure: number };
    readonly details: readonly { readonly section: string; readonly text: string }[];
  }): string[]
  {
    const limit = TAKE_SKETCH.cardChars;
    const details = input.details.map((detail) => ({ label: `${detail.section} details`, parts: TakeTextParts.split(detail.text, limit, `${detail.section} details, continued:`) }));
    const sketchText = `Sketch (score language):\n${input.score}`;
    const whole = { energy: input.energy.occurrences, lyrics: TakeCardWriter.lyricLines(input), curves: input.energy.curves };
    const inline = [...TakeCardWriter.header(input, whole), sketchText, TakeCardWriter.index(2, details)].join("\n");

    if (inline.length <= limit) {
      return [inline, ...details.flatMap((detail) => detail.parts)];
    }

    const sketch = { label: "the score sketch", parts: TakeTextParts.split(sketchText, limit, "Sketch, continued:") };

    for (const moved of [[], ["energy"], ["energy", "lyrics"], ["energy", "lyrics", "curves"]]) {
      const group = (
        kind: string,
        label: string,
        lines: readonly string[],
        continued: string,
      ): { readonly label: string; readonly parts: string[] } | null => (moved.includes(kind) ? { label, parts: TakeTextParts.split(lines.join("\n"), limit, continued) } : null);

      const energy = group("energy", "every section occurrence's energy", input.energy.occurrences, "Energy, continued:");
      const lyrics = group("lyrics", "the lyrics per section", TakeCardWriter.lyricLines(input, Infinity), "Lyrics, continued:");
      const curves = group("curves", "the per-bar curves", input.energy.curves, "Curves, continued:");
      const extras = [energy, lyrics, curves].filter((group) => group !== null);

      const first = (group: { readonly parts: readonly string[] } | null): number =>
        2 + extras.slice(0, extras.findIndex((entry) => entry === group)).reduce((sum, entry) => sum + entry.parts.length, 0);

      const card = [
        ...TakeCardWriter.header(input, {
          energy: energy === null ? input.energy.occurrences : [`${input.energy.compact} — every occurrence's line: ${TakeCardWriter.range(first(energy), energy.parts.length)}`],
          lyrics: lyrics === null ? TakeCardWriter.lyricLines(input) : [`Lyrics: per section in ${TakeCardWriter.range(first(lyrics), lyrics.parts.length)}.`],
          curves: curves === null ? input.energy.curves : [`Curves of intensity and voice height, one block per bar: ${TakeCardWriter.range(first(curves), curves.parts.length)}.`],
        }),
        TakeCardWriter.index(2, [...extras, sketch, ...details]),
      ].join("\n");

      if (card.length <= limit || moved.length === 3) {
        return [TakeTextParts.clip(card, limit), ...extras.flatMap((group) => group.parts), ...sketch.parts, ...details.flatMap((detail) => detail.parts)];
      }
    }

    return [];
  }

  static summary(facts: TakeSketchFacts, sections: readonly TakeSection[]): string
  {
    return TakeTextParts.clip(`${TakeCardWriter.labels(facts).join(" · ")} · form ${sections.map((section) => `${section.name} ${section.bars}`).join(" | ")}`, TAKE_SKETCH.cardLineChars);
  }

  static labels(facts: TakeSketchFacts): readonly string[]
  {
    return [`${facts.tempo} BPM`, facts.meter, `${TakePitchSpeller.noteName(facts.key.tonic, facts.key.tonic, facts.key.mode)} ${facts.key.mode}`];
  }

  private static header(
    input: Parameters<typeof TakeCardWriter.parts>[0],
    place: { readonly energy: readonly string[]; readonly lyrics: readonly string[]; readonly curves: readonly string[] },
  ): string[]
  {
    const { analysis, facts, sections, chords, lead } = input;
    const line = TAKE_SKETCH.cardLineChars;
    const definitions = sections.filter((section, index) => sections.findIndex((other) => other.name === section.name) === index);
    const sungBars = analysis.bars.filter((bar) => bar.vocals >= TAKE_SKETCH.vocalBar).length;
    const language = analysis.lyrics.language === null ? "no lyrics" : `lyrics: ${TAKE_CARD_LANGUAGES[analysis.lyrics.language] ?? analysis.lyrics.language}`;
    const key = `${TakePitchSpeller.noteName(facts.key.tonic, facts.key.tonic, facts.key.mode)} ${facts.key.mode}`;
    const keyConfidence = facts.fromMetadata.includes("key") ? "" : ` (${analysis.key.confidence.toFixed(2)})`;

    const lines = [
      [
        `${input.name} — audio take ${TakeCardWriter.clock(analysis.durationSeconds)}`,
        `${facts.tempo} BPM (${analysis.grid.tempoStable ? "stable" : "tempo drifts; the sketch uses the median"})`,
        facts.meter,
        `${key}${keyConfidence}`,
        `vocals in ${sungBars}/${analysis.bars.length} bars`,
        language,
      ].join(" · "),
    ];

    if (facts.fromMetadata.length > 0) {
      lines.push(`From the generator's metadata file next to the take: ${facts.fromMetadata.join(", ")}.`);
    }

    if (facts.meterNote !== null) {
      lines.push(facts.meterNote);
    }

    lines.push(TakeTextParts.clip(`Form: ${sections.map((section) => `${section.name} ${section.bars} (${section.startBar}–${section.startBar + section.bars - 1})`).join(" | ")}`, line));
    lines.push(...TakeCardWriter.oddBars(analysis, facts.meter));
    lines.push(TakeTextParts.clip(`Chords: ${definitions.map((section) => `${section.name}  ${TakeCardWriter.sectionChords(chords, section)}`).join(" ·  ")}`, line));

    lines.push(...place.lyrics, ...place.energy, ...place.curves, ...input.energy.summary);

    lines.push(
      `Audio: its stems (vocals, drums, bass, other) or the file itself (original) can play in a song as audio clips — a track with take and stem, clips with from/bars as in the form above; from=1 bars=${analysis.bars.length} on the first section plays the whole take over the song.`,
    );

    lines.push(
      `Confidence: chords ${input.confidence.chords.toFixed(2)} · structure ${input.confidence.structure.toFixed(2)} · ${TakeCardWriter.leadNote(lead)} · drums from the drum stem · vocals: ${
        TakeCardWriter.separation(analysis.vocalSeparation)
      } · the voice's register from its pitch contour (SwiftF0), its level from the vocal stem's loudness`,
    );

    return lines;
  }

  private static lyricLines(input: Parameters<typeof TakeCardWriter.parts>[0], words: number = TAKE_SKETCH.cardLyricWords): string[]
  {
    const { sections } = input;
    const sung = sections.map((section, index) => ({ section, text: input.lyrics[index] ?? "" })).filter(({ text }) => text.length > 0);

    if (sung.length === 0) {
      return [];
    }

    const text = `Lyrics: ${
      sung.map(({ section, text: lyric }) => `${section.name} (${section.startBar}–${section.startBar + section.bars - 1}) "${TakeCardWriter.words(lyric, words)}"`).join(" · ")
    }`;

    return [words === Infinity ? text : TakeTextParts.clip(text, TAKE_SKETCH.cardLineChars)];
  }

  private static index(first: number, groups: readonly { readonly label: string; readonly parts: readonly string[] }[]): string
  {
    let next = first;

    const entries = groups.map((group) => {
      const entry = `${TakeCardWriter.range(next, group.parts.length)} = ${group.label}`;

      next += group.parts.length;

      return entry;
    });

    return TakeTextParts.clip(`More: ${entries.join(", ")}`, TAKE_SKETCH.cardLineChars);
  }

  private static range(first: number, count: number): string
  {
    return count <= 1 ? `part ${first}` : `parts ${first}–${first + count - 1}`;
  }

  private static oddBars(analysis: TakeAnalysis, meter: string): string[]
  {
    const odd = TakeBarBeats.odd(analysis);

    if (odd.length === 0) {
      return [];
    }

    const unit = meter.split("/")[1] ?? "4";
    const bars = odd.map((entry) => `bar ${entry.bar} has ${entry.beats} beats`).join(", ");

    return [
      `Bars of another length: ${bars} (the take is in ${meter}). To keep the vocal's timing, give the song such a bar there: a one-bar section in ${
        odd[0]?.beats ?? 2
      }/${unit} (set_song sections "turn meter=${odd[0]?.beats ?? 2}/${unit}"); a clip of the take plays on through it. On a ${meter} bar it is stretched.`,
    ];
  }

  private static leadNote(lead: TakeLead | null): string
  {
    if (lead === null) {
      return "no lead line";
    }

    return lead.source === "vocals" ? "melody from the vocal stem, approximate" : `lead from the instrumental stem (single notes on ${Math.round(lead.confidence * 100)} % of its onsets), approximate`;
  }

  private static sectionChords(chords: readonly TakeBarChord[], section: TakeSection): string
  {
    const bars = chords.slice(section.startBar - 1, section.startBar - 1 + section.bars).map((chord) => (chord.second === null ? chord.symbol : `${chord.symbol} ${chord.second}`));
    const size = [1, 2, 4, 8].find((length) => length < bars.length && bars.every((symbol, index) => symbol === bars[index % length]));
    const loop = size === undefined ? bars : bars.slice(0, size);

    return loop.length <= TAKE_SKETCH.cardChordBars ? loop.join(" | ") : `${loop.slice(0, TAKE_SKETCH.cardChordBars).join(" | ")} | …`;
  }

  private static words(text: string, limit: number): string
  {
    const words = text.split(/\s+/).filter((word) => word.length > 0);

    return words.length <= limit ? words.join(" ") : `${words.slice(0, limit).join(" ")}…`;
  }

  private static separation(value: string): string
  {
    if (value === "clean") {
      return "clean (Mel-RoFormer)";
    }

    return value === "partly-clean" ? "clean in parts (Mel-RoFormer), fast elsewhere (HTDemucs)" : "fast (HTDemucs)";
  }

  private static clock(seconds: number): string
  {
    const whole = Math.round(seconds);

    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }
}
