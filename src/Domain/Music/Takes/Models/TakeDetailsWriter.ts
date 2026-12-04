import { TAKE_ENERGY } from "../Config/TakeEnergyConfig";
import type { TakeAnalysis } from "../Interfaces/TakeAnalysis";
import type { TakeNote } from "../Interfaces/TakeNote";
import type { TakeSection } from "../Interfaces/TakeSection";
import type { TakeBarChord } from "../Types/TakeBarChord";
import type { TakeLead } from "../Types/TakeLead";
import type { TakeBarGrid } from "./TakeBarGrid";
import { TakePitchSpeller } from "./TakePitchSpeller";

export class TakeDetailsWriter
{
  static details(input: {
    readonly analysis: TakeAnalysis;
    readonly grid: TakeBarGrid;
    readonly sections: readonly TakeSection[];
    readonly chords: readonly TakeBarChord[];
    readonly lead: TakeLead | null;
    readonly key: { readonly tonic: number; readonly mode: string };
  }): { readonly section: string; readonly text: string }[]
  {
    const { analysis, grid, sections, chords, lead } = input;
    const definitions = sections.filter((section, index) => sections.findIndex((other) => other.name === section.name) === index);
    const leadLabel = lead?.source === "other" ? "lead (instrumental stem)" : "melody";

    const first = definitions.map((section) => {
      const lines = [
        `${section.name} details (bars ${section.startBar}–${
          section.startBar + section.bars - 1
        }, ${section.role}). Steps count from 1, ${grid.stepsPerBar} to the bar. Notes: pitch (spelled in the key)@step+length in steps, then the transcription's confidence (not how loud it was played or sung). Drums: step lane+velocity …`,
      ];

      for (let bar = section.startBar - 1; bar < section.startBar - 1 + section.bars; bar += 1) {
        const chord = chords[bar];
        const harmony = chord === undefined ? "NC" : `${chord.symbol}${chord.second === null ? "" : ` then ${chord.second}`}`;

        const parts = [
          `bar ${bar + 1}: ${harmony}`,
          TakeDetailsWriter.notes("bass", analysis.notes.bass, grid, bar, input.key),
          TakeDetailsWriter.notes(leadLabel, lead?.notes ?? [], grid, bar, input.key),
          TakeDetailsWriter.notes("other", analysis.notes.other, grid, bar, input.key),
          TakeDetailsWriter.drums(analysis.drums, grid, bar),
        ].filter((part) => part !== "");

        lines.push(parts.join(" · "));
      }

      return { section: section.name, text: lines.join("\n") };
    });

    return [...first, ...TakeDetailsWriter.resung(input)];
  }

  private static resung(input: Parameters<typeof TakeDetailsWriter.details>[0]): { readonly section: string; readonly text: string }[]
  {
    const { grid, sections, chords, lead } = input;

    if (lead?.source !== "vocals") {
      return [];
    }

    const seen = new Map<string, TakeSection>();
    const out: { section: string; text: string }[] = [];
    const counts = new Map<string, number>();

    for (const section of sections) {
      const occurrence = (counts.get(section.name) ?? 0) + 1;
      const original = seen.get(section.name);

      counts.set(section.name, occurrence);

      if (original === undefined) {
        seen.set(section.name, section);
        continue;
      }

      const change = TakeDetailsWriter.change(lead.notes, grid, original, section);

      if (change === null) {
        continue;
      }

      const label = `${section.name}#${occurrence}`;
      const lines = [`${label} melody (bars ${section.startBar}–${section.startBar + section.bars - 1}): ${change} than the first ${section.name}. Notes as in the details above.`];

      for (let bar = section.startBar - 1; bar < section.startBar - 1 + section.bars; bar += 1) {
        const chord = chords[bar];
        const melody = TakeDetailsWriter.notes("melody", lead.notes, grid, bar, input.key);

        lines.push(`bar ${bar + 1}: ${chord === undefined ? "NC" : chord.symbol}${melody === "" ? "" : ` · ${melody}`}`);
      }

      out.push({ section: label, text: lines.join("\n") });
    }

    return out;
  }

  private static change(notes: readonly TakeNote[], grid: TakeBarGrid, first: TakeSection, later: TakeSection): string | null
  {
    const positions = (section: TakeSection): { readonly key: string; readonly pitch: number }[] =>
      notes
        .map((note) => ({ note, bar: grid.barOf(note.start) }))
        .filter(({ bar }) => bar >= section.startBar - 1 && bar < section.startBar - 1 + section.bars)
        .map(({ note, bar }) => ({ key: `${bar - section.startBar + 1}@${grid.stepOf(bar, note.start)}`, pitch: note.pitch }));

    const before = positions(first);
    const after = positions(later);

    if (after.length === 0) {
      return null;
    }

    const median = (values: readonly { readonly pitch: number }[]): number => [...values].map((value) => value.pitch).sort((left, right) => left - right)[Math.floor(values.length / 2)] ?? 0;
    const shift = before.length === 0 ? 0 : median(after) - median(before);

    if (Math.abs(shift) >= TAKE_ENERGY.differentPitch) {
      return `sung ${Math.abs(shift)} semitones ${shift > 0 ? "higher" : "lower"}`;
    }

    const earlier = new Set(before.map((entry) => `${entry.key}:${entry.pitch}`));
    const shared = after.filter((entry) => earlier.has(`${entry.key}:${entry.pitch}`)).length;
    const union = before.length + after.length - shared;

    return union > 0 && shared / union < TAKE_ENERGY.sameNotes ? "a different line" : null;
  }

  private static notes(label: string, notes: readonly TakeNote[], grid: TakeBarGrid, bar: number, key: { readonly tonic: number; readonly mode: string }): string
  {
    const inBar = notes.filter((note) => grid.barOf(note.start) === bar).sort((left, right) => left.start - right.start || left.pitch - right.pitch);

    if (inBar.length === 0) {
      return "";
    }

    const step = grid.stepSeconds(bar);

    return `${label} ${
      inBar.map((note) =>
        `${TakePitchSpeller.noteName(note.pitch, key.tonic, key.mode)}${Math.floor(note.pitch / 12) - 1}@${grid.stepOf(bar, note.start) + 1}+${
          TakeDetailsWriter.steps((note.end - note.start) / step)
        } ${TakeDetailsWriter.confidence(note.confidence)}`
      ).join(", ")
    }`;
  }

  private static drums(hits: TakeAnalysis["drums"], grid: TakeBarGrid, bar: number): string
  {
    const steps = new Map<number, string[]>();

    for (const hit of [...hits].filter((entry) => grid.barOf(entry.time) === bar).sort((left, right) => left.time - right.time)) {
      const step = grid.stepOf(bar, hit.time) + 1;

      steps.set(step, [...(steps.get(step) ?? []), `${hit.lane}${hit.velocity}`]);
    }

    return steps.size === 0 ? "" : `drums ${[...steps].map(([step, lanes]) => `${step} ${lanes.join(" ")}`).join(", ")}`;
  }

  private static steps(value: number): string
  {
    const halves = Math.max(1, Math.round(value * 2));

    return halves % 2 === 0 ? String(halves / 2) : (halves / 2).toFixed(1);
  }

  private static confidence(value: number): string
  {
    return value.toFixed(2).replace(/^0/u, "");
  }
}
