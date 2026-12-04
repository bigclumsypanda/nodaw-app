import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import type { MusicAnalysisProgress, MusicAnalysisStatus } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import { TAKE_KEPT_ANALYSES } from "../Config/TakeCardConfig";
import type { TakeAnalysisState } from "../Interfaces/TakeAnalysisState";

export class TakeAnalysisStates
{
  private readonly states = new Map<string, TakeAnalysisState>();
  private readonly cleanStates = new Map<string, TakeAnalysisState>();
  private readonly analyses = new Map<string, SongAnalysis>();
  private readonly revisions = new Map<string, number>();
  private readonly listeners = new Set<() => void>();

  state(sha256: string): TakeAnalysisState
  {
    return this.states.get(sha256) ?? { sha256, status: { state: "idle" }, etaSeconds: null };
  }

  cleanState(sha256: string): TakeAnalysisState
  {
    return this.cleanStates.get(sha256) ?? { sha256, status: { state: "idle" }, etaSeconds: null };
  }

  revision(sha256: string): number
  {
    return this.revisions.get(sha256) ?? 0;
  }

  set(sha256: string, status: MusicAnalysisStatus, etaSeconds: number | null): void
  {
    const was = this.states.get(sha256)?.status.state;

    this.states.set(sha256, { sha256, status, etaSeconds });

    if (status.state !== "ready" && was === "ready") {
      this.changed(sha256);
    }

    this.emit();
  }

  setClean(sha256: string, status: MusicAnalysisStatus, etaSeconds: number | null): boolean
  {
    const previous = this.cleanStates.get(sha256)?.status.state;
    const interrupted = (previous === "queued" || previous === "running") && (status.state === "idle" || status.state === "failed");

    this.cleanStates.set(sha256, { sha256, status, etaSeconds });

    if (status.state === "ready" || interrupted) {
      this.changed(sha256);
    }

    this.emit();

    return interrupted;
  }

  cached(sha256: string): SongAnalysis | undefined
  {
    const cached = this.analyses.get(sha256);

    if (cached !== undefined) {
      this.analyses.delete(sha256);
      this.analyses.set(sha256, cached);
    }

    return cached;
  }

  keep(sha256: string, analysis: SongAnalysis, revision: number): void
  {
    if (revision !== this.revision(sha256)) {
      return;
    }

    this.analyses.set(sha256, analysis);

    for (const held of this.analyses.keys()) {
      if (this.analyses.size <= TAKE_KEPT_ANALYSES) {
        return;
      }

      this.analyses.delete(held);
    }
  }

  forget(sha256: string): void
  {
    this.states.delete(sha256);
    this.cleanStates.delete(sha256);
    this.analyses.delete(sha256);
    this.revisions.delete(sha256);
  }

  unavailable(): string[]
  {
    return [...this.states].filter(([, state]) => state.status.state === "unavailable").map(([sha256]) => sha256);
  }

  settled(sha256: string, signal?: AbortSignal): Promise<TakeAnalysisState>
  {
    return new Promise<TakeAnalysisState>((resolve, reject) => {
      const check = (): boolean => {
        const state = this.state(sha256);

        if (!TakeAnalysisStates.isSettled(state.status)) {
          return false;
        }

        stop();
        resolve(state);

        return true;
      };

      const onAbort = (): void => {
        stop();
        reject(signal?.reason instanceof Error ? signal.reason : new Error("stopped"));
      };

      const unsubscribe = this.subscribe(() => {
        check();
      });

      const stop = (): void => {
        unsubscribe();
        signal?.removeEventListener("abort", onAbort);
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      if (signal?.aborted === true) {
        onAbort();

        return;
      }

      check();
    });
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  emit(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private static isSettled(status: MusicAnalysisStatus): boolean
  {
    return status.state === "ready" || status.state === "failed" || status.state === "unavailable";
  }

  static statusOf(progress: MusicAnalysisProgress): MusicAnalysisStatus
  {
    switch (progress.stage) {
      case "queued":
        return { state: "queued" };

      case "ready":
        return { state: "ready" };

      case "idle":
        return { state: "idle" };

      default:
        return { state: "running", stage: progress.stage, fraction: progress.fraction };
    }
  }

  private changed(sha256: string): void
  {
    this.analyses.delete(sha256);
    this.revisions.set(sha256, this.revision(sha256) + 1);
  }
}
