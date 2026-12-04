import type { ParsedNotes } from "../Types/ParsedNotes";
import type { PlacedNote } from "../Types/PlacedNote";

export class NotesClipLoop
{
  static *place(parsed: ParsedNotes, section: { readonly bars: number; readonly barTicks: number; readonly repeats: boolean }): Generator<PlacedNote>
  {
    const passBars = NotesClipLoop.passBars(parsed, section.barTicks);
    const passes = section.repeats ? Math.max(1, Math.ceil(section.bars / passBars)) : 1;
    const sectionEnd = section.bars * section.barTicks;
    const segments = parsed.notes.map((token) => NotesClipLoop.segmentOf(parsed.barTicks, token.offsetTicks));

    for (let pass = 0; pass < passes; pass += 1) {
      const shift = pass * passBars * section.barTicks;

      for (const [index, token] of parsed.notes.entries()) {
        const offsetTicks = token.offsetTicks + shift;
        const repeated = pass > 0;

        if (repeated && offsetTicks >= sectionEnd) {
          continue;
        }

        const durationTicks = repeated ? Math.min(token.durationTicks, sectionEnd - offsetTicks) : token.durationTicks;
        const bar = (segments[index] ?? 0) + pass * passBars;

        yield { token, offsetTicks, durationTicks, bar };
      }
    }
  }

  static passBars(parsed: ParsedNotes, barTicks: number): number
  {
    const written = parsed.barTicks.reduce((sum, ticks) => sum + ticks, 0);
    const end = parsed.notes.reduce((latest, note) => Math.max(latest, note.offsetTicks + note.durationTicks), written);
    const lengthBars = Math.ceil(end / Math.max(1, barTicks));

    return Math.max(1, parsed.barTicks.length, lengthBars);
  }

  private static segmentOf(barTicks: ReadonlyArray<number>, offset: number): number
  {
    let cursor = 0;

    for (let i = 0; i < barTicks.length; i += 1) {
      cursor += barTicks[i] ?? 0;

      if (offset < cursor) {
        return i;
      }
    }

    return Math.max(0, barTicks.length - 1);
  }
}
