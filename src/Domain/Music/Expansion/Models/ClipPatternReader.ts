import type { ClipExpandInput } from "../../Expansion/Types/ClipExpansion";
import type { MiniBar } from "../../Expansion/Types/MiniPattern";
import type { ScoreDiagnostic } from "../../Score/Types/ScoreAst";
import { MiniNotation } from "./MiniNotation";

export class ClipPatternReader
{
  static bar(input: ClipExpandInput, pattern: string, bar: number, diagnostics: ScoreDiagnostic[]): MiniBar | null
  {
    const parsed = MiniNotation.parse(pattern, { barIndex: bar });

    const report = (diagnostic: ScoreDiagnostic): void => {
      if (!diagnostics.some((known) => known.code === diagnostic.code && known.message === diagnostic.message)) {
        diagnostics.push(diagnostic);
      }
    };

    if (parsed.bars.length > input.bars) {
      report({
        line: input.clip.line,
        column: 1,
        code: "pattern-too-long",
        message: `Pattern is longer than its section (${parsed.bars.length} bars for ${input.bars}).`,
        hint: "Shorten the pattern with fewer `|` segments; a shorter pattern loops instead.",
      });
    }

    for (const problem of parsed.errors) {
      report({ line: input.clip.line, column: 1, code: "syntax", message: problem.message, hint: problem.hint });
    }

    return parsed.bars[bar % Math.max(1, parsed.bars.length)] ?? null;
  }
}
