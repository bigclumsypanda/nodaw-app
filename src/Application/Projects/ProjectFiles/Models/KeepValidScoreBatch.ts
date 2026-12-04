import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";
import { ScoreExpansionCheck } from "@/Domain/Transactions/Models/ScoreExpansionCheck";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import type { ScoreBatchOutcome, ScoreCommand, ScoreItemError } from "@/Domain/Transactions/Types/ScoreCommand";

export class KeepValidScoreBatch
{
  private static readonly ROUNDS = 3;

  static apply(before: string, commands: readonly ScoreCommand[], check: ((text: string) => readonly ScoreDiagnostic[]) | null = null): ScoreBatchOutcome
  {
    let kept = commands.map((command, index) => ({ command, index }));
    const unplayable: ScoreItemError[] = [];
    let introduced: ScoreDiagnostic[] = [];
    let failure = "No item could be applied.";

    for (let round = 0; round < KeepValidScoreBatch.ROUNDS && kept.length > 0; round += 1) {
      const result = ScoreTransactionEngine.applyBatch(before, kept.map((entry) => entry.command), true);
      const original = (item: ScoreItemError): ScoreItemError => ({ index: kept[item.index]?.index ?? item.index, error: item.error });

      const text = result.ok ? result.text : (result.invalidText ?? null);

      if (text === null) {
        return result.ok ? result : { ...result, errors: [...unplayable, ...(result.errors ?? []).map(original)] };
      }

      introduced = result.ok ? ScoreExpansionCheck.introduced(before, text, check) : [...(result.diagnostics ?? [])];
      failure = result.ok ? "The batch would leave clips that cannot play." : result.error;

      if (result.ok && introduced.length === 0) {
        const skipped = [...unplayable, ...(result.skipped ?? []).map(original)].sort((left, right) => left.index - right.index);

        return { ...result, ...(skipped.length === 0 ? {} : { skipped }) };
      }

      const culprits = KeepValidScoreBatch.culprits(text, introduced, kept.map((entry) => entry.command));

      if (culprits.size === 0) {
        break;
      }

      unplayable.push(...[...culprits].map(([position, error]) => ({ index: kept[position]?.index ?? position, error })));
      kept = kept.filter((_, position) => !culprits.has(position));
    }

    return { ok: false, error: failure, diagnostics: introduced, ...(unplayable.length === 0 ? {} : { errors: unplayable }) };
  }

  private static culprits(text: string, problems: readonly ScoreDiagnostic[], commands: readonly ScoreCommand[]): ReadonlyMap<number, string>
  {
    const clips = ScoreParser.parse({ text }).clips;
    const culprits = new Map<number, string>();

    for (const problem of problems) {
      const clip = clips.find((candidate) => candidate.line === problem.line);

      if (clip === undefined) {
        continue;
      }

      commands.forEach((command, position) => {
        const address = "address" in command ? command.address : null;
        const same = address !== null && address.track === clip.track && address.section === clip.section && address.occurrence === clip.occurrence && address.variant === clip.variant;

        if (same) {
          culprits.set(position, `${problem.message}${problem.hint === "" ? "" : ` Hint: ${problem.hint}`}`);
        }
      });
    }

    return culprits;
  }
}
