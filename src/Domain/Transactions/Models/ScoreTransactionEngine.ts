import { ExpansionLimits } from "@/Domain/Music/Expansion/Models/ExpansionLimits";
import { DEFAULT_SCORE_TEXT } from "@/Domain/Music/Score/Config/ScoreDefaults";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScorePrinter } from "@/Domain/Music/Score/Models/ScorePrinter";
import type { ScoreBatchOutcome, ScoreCommand, ScoreItemError } from "../Types/ScoreCommand";
import { ScoreCommandApplier } from "./ScoreCommandApplier";
import { ScoreGearCommandEditor } from "./ScoreGearCommandEditor";

export class ScoreTransactionEngine
{
  static applyBatch(text: string, commands: readonly ScoreCommand[], skipFailing = false): ScoreBatchOutcome
  {
    if (commands.length === 0) {
      return { ok: false, error: "A score transaction needs at least one command." };
    }

    const base = text.trim() === "" ? DEFAULT_SCORE_TEXT : text;
    let score = ScoreParser.parse({ text: base });

    if (score.diagnostics.length > 0) {
      return {
        ok: false,
        error: "The score text has parse errors; fix them before editing.",
        diagnostics: score.diagnostics,
      };
    }

    const before = score;
    const changed: string[] = [];
    const skipped: ScoreItemError[] = [];

    for (let index = 0; index < commands.length; index += 1) {
      const command = commands[index];

      if (command === undefined) {
        continue;
      }

      const applied = ScoreCommandApplier.apply(score, command);

      if (applied.error !== undefined && skipFailing) {
        skipped.push({ index, error: applied.error });
        continue;
      }

      if (applied.error !== undefined) {
        const error = `Command ${index} (\`${command.kind}\`) was not applied: ${applied.error}`;

        return { ok: false, error, failedIndex: index, appliedCount: index, errors: [{ index, error: applied.error }] };
      }

      score = applied.score;
      changed.push(...applied.changed);
    }

    if (skipped.length === commands.length) {
      return { ok: false, error: `No command applied: ${skipped[0]?.error ?? ""}`, errors: skipped };
    }

    const released = ScoreGearCommandEditor.released(before, score);

    score = released.score;
    changed.push(...released.changed);

    const refusal = ExpansionLimits.refusal(score);

    if (refusal !== null) {
      return { ok: false, error: `The transaction would exceed the score limits: ${refusal.message}`, failedIndex: commands.length - 1 };
    }

    const next = ScorePrinter.print({ score });
    const reparsed = ScoreParser.parse({ text: next });

    if (reparsed.diagnostics.length > 0) {
      return {
        ok: false,
        error: "The transaction would produce an invalid score.",
        diagnostics: reparsed.diagnostics,
        invalidText: next,
      };
    }

    return { ok: true, text: next, changed, inactiveMacros: ScoreCommandApplier.inactiveMacros(score), ...(skipped.length === 0 ? {} : { skipped }) };
  }
}
