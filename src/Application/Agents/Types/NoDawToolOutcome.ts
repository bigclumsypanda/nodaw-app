import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";

export type NoDawToolOutcome = {
  readonly ok: true;
  readonly summary?: string;
  readonly previousRevision?: number;
  readonly revision?: number;
  readonly data?: unknown;
} | {
  readonly ok: false;
  readonly error: string;
  readonly conflict?: boolean;
  readonly diagnostics?: ReadonlyArray<ScoreDiagnostic>;
};
