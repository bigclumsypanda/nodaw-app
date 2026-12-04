import type { BarHarmony } from "../../Expansion/Types/ClipExpansion";
import type { FormEntry, Score, ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { ChordResolver } from "../../Theory/Models/ChordResolver";

export class SectionHarmonies
{
  static of(score: Score, entry: FormEntry, tonicPc: number, diagnostics: ScoreDiagnostic[]): BarHarmony[]
  {
    const line = score.chords.find((c) => c.section === entry.section && (c.variant ?? null) === (entry.variant ?? null))
      ?? score.chords.find((c) => c.section === entry.section && c.variant === null);

    const out: BarHarmony[] = [];

    if (line === undefined) {
      const needsHarmony = score.clips.some((c) => c.section === entry.section && (c.kind === "chord" || c.kind === "line" || c.kind === "arp"));

      if (needsHarmony) {
        diagnostics.push({
          line: entry.line,
          column: 1,
          code: "unknown-section",
          message: `Section \`${entry.section}\` has no \`chords\` line.`,
          hint: "Add e.g. `chords A: i7 | IV9 | i7 | bVII`, or use `NC` bars for non-harmonic material.",
        });
      }

      for (let i = 0; i < entry.bars; i += 1) {
        out.push({ symbol: "NC", chord: null, noChord: true, composition: null });
      }

      return out;
    }

    if (line.symbols.length > entry.bars) {
      diagnostics.push({
        line: line.line,
        column: 1,
        code: "pattern-too-long",
        message: `Chords line is longer than its section (${line.symbols.length} symbols for ${entry.bars} bars).`,
        hint: "Keep one symbol per bar; a shorter line loops instead.",
      });
    }

    for (let bar = 0; bar < entry.bars; bar += 1) {
      const symbol = line.symbols[bar % line.symbols.length] ?? "NC";

      if (ChordResolver.isNoChord(symbol)) {
        out.push({ symbol, chord: null, noChord: true, composition: null });
        continue;
      }

      const roman = ChordResolver.resolveRoman(symbol, tonicPc);
      const resolved = roman ?? ChordResolver.resolveSymbol(symbol);

      if (resolved === null) {
        diagnostics.push({
          line: line.line,
          column: 1,
          code: "impossible-reference",
          message: `Cannot parse chord \`${symbol}\`.`,
          hint:
            "Use Roman numerals (`i7`, `bVII`, `V7sus4`) or symbols (`Dm`, `Csus4`, `C5`, `Dm7/C`): a root, then m, maj, dim or aug, then 5, 6, 7, 9, 11, 13 or add9/add11/add13, altered tensions #5 b5 #9 b9 #11 b13 after the extension (`D7#9`), sus2/sus4 last, `/bass` for a slash chord.",
        });

        out.push({ symbol, chord: null, noChord: true, composition: null });
        continue;
      }

      out.push({ symbol, chord: resolved, noChord: false, composition: ChordResolver.compose(resolved) });
    }

    return out;
  }
}
