import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";

export class ScoreExpansionCheck
{
  static introduced(before: string, after: string, check: ((text: string) => readonly ScoreDiagnostic[]) | null = null): ScoreDiagnostic[]
  {
    const existing = new Map<string, number>();
    const problems = (text: string): ScoreDiagnostic[] => [...ScoreExpansionCheck.problems(text), ...(check === null || text.trim() === "" ? [] : check(text))];

    for (const diagnostic of problems(before)) {
      const key = ScoreExpansionCheck.key(diagnostic);

      existing.set(key, (existing.get(key) ?? 0) + 1);
    }

    return problems(after).filter((diagnostic) => {
      const key = ScoreExpansionCheck.key(diagnostic);
      const left = existing.get(key) ?? 0;

      existing.set(key, left - 1);

      return left <= 0;
    });
  }

  private static problems(text: string): ScoreDiagnostic[]
  {
    if (text.trim() === "") {
      return [];
    }

    return ExpansionEngine.expand(ScoreParser.parse({ text })).diagnostics.filter((diagnostic) => diagnostic.code !== "inactive-macro");
  }

  private static key(diagnostic: ScoreDiagnostic): string
  {
    return `${diagnostic.code}\u0000${diagnostic.message}`;
  }
}
