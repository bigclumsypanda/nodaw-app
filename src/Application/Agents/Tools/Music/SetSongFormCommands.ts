import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

import type { FormEntryWanted } from "../../Interfaces/FormEntryWanted";
import type { FormEntryWorking } from "../../Interfaces/FormEntryWorking";

export class SetSongFormCommands
{
  // New entries go in before any removal so a kept section never loses its last occurrence and with it its clips and chords.
  static build(current: readonly { section: string; variant: string | null; bars: number; occurrence: number }[], target: readonly Record<string, unknown>[]): ScoreCommand[]
  {
    const wanted: FormEntryWanted[] = target.map((entry) => ({
      section: String(entry["section"]),
      variant: typeof entry["variant"] === "string" ? entry["variant"] : null,
      bars: typeof entry["bars"] === "number" ? entry["bars"] : 0,
    }));

    const existing: FormEntryWorking[] = current.map((entry) => ({ section: entry.section, variant: entry.variant ?? null, bars: entry.bars, keep: false }));
    const matches = SetSongFormCommands.matches(existing, wanted);
    const working = [...existing];
    const commands: ScoreCommand[] = [];
    let position = 0;

    for (const [index, entry] of wanted.entries()) {
      const matched = matches.get(index);

      if (matched !== undefined) {
        matched.keep = true;
        position = working.indexOf(matched) + 1;
        continue;
      }

      working.splice(position, 0, { ...entry, keep: true });
      commands.push({ kind: "insertFormEntry", index: position, section: entry.section, variant: entry.variant, bars: entry.bars });
      position += 1;
    }

    for (let index = working.length - 1; index >= 0; index -= 1) {
      if (!working[index]!.keep) {
        commands.push({ kind: "removeFormEntry", index });
        working.splice(index, 1);
      }
    }

    for (const [index, entry] of working.entries()) {
      const bars = wanted[index]!.bars;

      if (entry.bars !== bars) {
        commands.push({ kind: "setFormBars", section: entry.section, variant: entry.variant, occurrence: SetSongFormCommands.occurrenceAt(working, index), bars });
        entry.bars = bars;
      }
    }

    return commands;
  }

  private static matches(existing: readonly FormEntryWorking[], wanted: readonly FormEntryWanted[]): Map<number, FormEntryWorking>
  {
    const same = (left: FormEntryWorking, right: FormEntryWanted) => left.section === right.section && left.variant === right.variant;
    const lengths = Array.from({ length: existing.length + 1 }, () => new Array<number>(wanted.length + 1).fill(0));

    for (let from = existing.length - 1; from >= 0; from -= 1) {
      for (let to = wanted.length - 1; to >= 0; to -= 1) {
        lengths[from]![to] = same(existing[from]!, wanted[to]!) ? lengths[from + 1]![to + 1]! + 1 : Math.max(lengths[from + 1]![to]!, lengths[from]![to + 1]!);
      }
    }

    const matches = new Map<number, FormEntryWorking>();
    let from = 0;
    let to = 0;

    while (from < existing.length && to < wanted.length) {
      if (same(existing[from]!, wanted[to]!)) {
        matches.set(to, existing[from]!);
        from += 1;
        to += 1;
      } else if (lengths[from + 1]![to]! >= lengths[from]![to + 1]!) {
        from += 1;
      } else {
        to += 1;
      }
    }

    return matches;
  }

  private static occurrenceAt(entries: readonly { section: string; variant: string | null }[], index: number): number
  {
    const entry = entries[index]!;
    let occurrence = 0;

    for (let cursor = 0; cursor <= index; cursor += 1) {
      const item = entries[cursor]!;

      if (item.section === entry.section && (item.variant ?? null) === (entry.variant ?? null)) {
        occurrence += 1;
      }
    }

    return occurrence;
  }
}
