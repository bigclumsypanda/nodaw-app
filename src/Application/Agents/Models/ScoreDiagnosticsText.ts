import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";

export class ScoreDiagnosticsText
{
  private static readonly LIMIT = 6;

  static describe(diagnostics: ReadonlyArray<ScoreDiagnostic> | undefined): string
  {
    if (diagnostics === undefined || diagnostics.length === 0) {
      return "";
    }

    const shown = diagnostics.slice(0, ScoreDiagnosticsText.LIMIT).map((diagnostic) => `line ${diagnostic.line} [${diagnostic.code}] ${diagnostic.message} Hint: ${diagnostic.hint}`);
    const more = diagnostics.length > ScoreDiagnosticsText.LIMIT ? ` (+${diagnostics.length - ScoreDiagnosticsText.LIMIT} more)` : "";

    return ` Problems: ${shown.join(" | ")}${more}`;
  }
}
