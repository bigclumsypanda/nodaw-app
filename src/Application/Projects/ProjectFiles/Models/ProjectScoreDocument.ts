import type { ScoreDiagnostic } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import type { ProjectSong } from "@/Domain/Project/Interfaces/ProjectSong";
import { ProjectSongEdits } from "@/Domain/Project/Models/ProjectSongEdits";
import { ProjectSongs } from "@/Domain/Project/Models/ProjectSongs";
import type { ScoreTransactionOptions } from "@/Domain/Transactions/Interfaces/ScoreTransactionOptions";
import { ScoreExpansionCheck } from "@/Domain/Transactions/Models/ScoreExpansionCheck";
import { ScoreRevision } from "@/Domain/Transactions/Models/ScoreRevision";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { ScoreVolumeCommands } from "@/Domain/Transactions/Models/ScoreVolumeCommands";
import type { ScoreCommand, ScoreTransactionOutcome } from "@/Domain/Transactions/Types/ScoreCommand";
import { SCORE_VOLUME_MOVES_KEPT } from "../Config/ScoreVolumeMovesConfig";
import type { ProjectScoreCommit } from "../Interfaces/ProjectScoreCommit";
import type { AgentScoreChange } from "../Types/AgentScoreChange";
import { KeepValidScoreBatch } from "./KeepValidScoreBatch";

export class ProjectScoreDocument
{
  private gateHeld = false;
  private readonly volumeMoves = new Map<string, string>();
  private readonly readProject: () => ProjectFile;
  private readonly readSongId: () => string;
  private readonly commitProject: ProjectScoreCommit;
  private clipCheck: ((text: string) => readonly ScoreDiagnostic[]) | null = null;
  private readonly agentCommits = new Set<(change: AgentScoreChange) => void>();

  constructor(readProject: () => ProjectFile, readSongId: () => string, commitProject: ProjectScoreCommit)
  {
    this.readProject = readProject;
    this.readSongId = readSongId;
    this.commitProject = commitProject;
  }

  get revision(): string
  {
    return ScoreRevision.of(this.song(this.readProject()).score);
  }

  get settledRevision(): string
  {
    return this.settled(this.revision);
  }

  matches(revision: string): boolean
  {
    const current = this.revision;
    const settled = this.settled(current);

    return revision === current || revision === settled || this.settled(revision) === settled;
  }

  setClipCheck(check: ((text: string) => readonly ScoreDiagnostic[]) | null): void
  {
    this.clipCheck = check;
  }

  watchAgentCommits(listener: (change: AgentScoreChange) => void): () => void
  {
    this.agentCommits.add(listener);

    return () => this.agentCommits.delete(listener);
  }

  agentReplaced(text: string): void
  {
    this.announce({ kind: "score", text });
  }

  get agentGateHeld(): boolean
  {
    return this.gateHeld;
  }

  setAgentGate(held: boolean): void
  {
    this.gateHeld = held;
  }

  apply(commands: readonly ScoreCommand[], options: ScoreTransactionOptions = {}): ScoreTransactionOutcome
  {
    const project = this.readProject();
    const song = this.song(project);
    const source = options.source ?? "user";

    if (source === "agent") {
      if (this.gateHeld) {
        return { ok: false, error: "An interactive editing session holds the document; retry when it ends.", held: true };
      }

      if (options.expectedRevision !== undefined && !this.matches(options.expectedRevision)) {
        return { ok: false, error: `Stale revision: the score changed since ${options.expectedRevision}; re-read it and retry.`, conflict: true };
      }
    }

    const keepValid = source === "agent" && options.keepValid === true;
    const result = keepValid ? KeepValidScoreBatch.apply(song.score, commands, this.clipCheck) : ScoreTransactionEngine.applyBatch(song.score, commands);

    if (!result.ok) {
      return {
        ok: false,
        error: result.error,
        ...(result.failedIndex === undefined ? {} : { failedIndex: result.failedIndex }),
        ...(result.errors === undefined ? {} : { errors: result.errors }),
        ...(result.diagnostics === undefined ? {} : { diagnostics: result.diagnostics }),
      };
    }

    const introduced = source === "agent" && !keepValid ? ScoreExpansionCheck.introduced(song.score, result.text, this.clipCheck) : [];

    if (introduced.length > 0) {
      return { ok: false, error: "The batch would leave clips that cannot play.", diagnostics: introduced };
    }

    const edited = options.projectEdit?.(project) ?? project;
    const next = ProjectSongEdits.withScore(edited, song.id, result.text, new Date().toISOString());

    this.commitProject(next, `score:${commands.map((command) => command.kind).join(",")}`, "score-transaction");

    if (source === "user" && ScoreVolumeCommands.only(commands)) {
      this.rememberVolumeMove(ScoreRevision.of(song.score), ScoreRevision.of(result.text));
    }

    if (source === "agent") {
      this.announce({ kind: "commands", commands });
    }

    return {
      ok: true,
      changed: result.changed,
      text: result.text,
      revision: ScoreRevision.of(result.text),
      inactiveMacros: result.inactiveMacros,
      ...(result.skipped === undefined ? {} : { skipped: result.skipped }),
    };
  }

  private announce(change: AgentScoreChange): void
  {
    for (const listener of this.agentCommits) {
      try {
        listener(change);
      } catch (error) {
        console.warn("[nodaw] a listener of the assistant's edits failed", error);
      }
    }
  }

  private settled(revision: string): string
  {
    return this.volumeMoves.get(revision) ?? revision;
  }

  private rememberVolumeMove(before: string, after: string): void
  {
    const settled = this.settled(before);

    this.volumeMoves.delete(after);

    if (settled === after) {
      return;
    }

    this.volumeMoves.set(after, settled);

    const oldest = this.volumeMoves.keys().next();

    if (this.volumeMoves.size > SCORE_VOLUME_MOVES_KEPT && oldest.done !== true) {
      this.volumeMoves.delete(oldest.value);
    }
  }

  private song(project: ProjectFile): ProjectSong
  {
    const song = ProjectSongs.find(project, this.readSongId());

    if (song === undefined) {
      throw new Error("the active song is not in the project");
    }

    return song;
  }
}
