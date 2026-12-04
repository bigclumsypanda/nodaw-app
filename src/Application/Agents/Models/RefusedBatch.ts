import type { ScoreCommand, ScoreTransactionOutcome } from "@/Domain/Transactions/Types/ScoreCommand";

import type { NoDawToolOutcome } from "../Types/NoDawToolOutcome";
import { NotAppliedReport } from "./NotAppliedReport";
import { ScoreDiagnosticsText } from "./ScoreDiagnosticsText";

export class RefusedBatch
{
  static outcome(outcome: Extract<ScoreTransactionOutcome, { ok: false }>, commands: readonly ScoreCommand[], keepValid: boolean): NoDawToolOutcome
  {
    if (outcome.conflict === true) {
      return { ok: false, conflict: true, error: `${outcome.error} Call get_song to read the current revision and retry.` };
    }

    if (outcome.held === true) {
      return { ok: false, error: outcome.error };
    }

    const failed = keepValid ? NotAppliedReport.items(commands, outcome.errors) : [];
    let prefix = outcome.failedIndex === undefined ? "" : `item ${outcome.failedIndex}: `;

    if (failed.length > 0) {
      prefix = `${failed.join("; ")}. `;
    }

    return {
      ok: false,
      error: `Nothing was applied. ${prefix}${outcome.error}${ScoreDiagnosticsText.describe(outcome.diagnostics)}`,
      ...(outcome.diagnostics === undefined ? {} : { diagnostics: outcome.diagnostics }),
    };
  }
}
