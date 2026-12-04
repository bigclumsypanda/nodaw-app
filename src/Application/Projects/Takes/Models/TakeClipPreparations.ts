import type { MusicAnalysisPort, PreparedTakeClip, TakeClipRequest } from "@/Application/Ports/Interfaces/MusicAnalysisPort";

import { TAKE_KEPT_CLIPS, TAKE_KEPT_FAILURES } from "../Config/TakeClipStoreConfig";
import type { TakeClipJob } from "../Types/TakeClipJob";

export class TakeClipPreparations
{
  private readonly port: Pick<MusicAnalysisPort, "prepareTakeClip" | "cancelTakeClip">;
  private readonly holds: (stamp: string | null, sha256: string) => boolean;
  private readonly settled: () => void;
  private readonly clips = new Map<string, PreparedTakeClip>();
  private readonly failures = new Map<string, { readonly sha256: string; readonly message: string }>();
  private readonly running = new Map<string, TakeClipJob>();
  private next = 0;

  constructor(port: Pick<MusicAnalysisPort, "prepareTakeClip" | "cancelTakeClip">, holds: (stamp: string | null, sha256: string) => boolean, settled: () => void)
  {
    this.port = port;
    this.holds = holds;
    this.settled = settled;
  }

  prepared(key: string): PreparedTakeClip | undefined
  {
    return this.clips.get(key);
  }

  failure(key: string): string | undefined
  {
    return this.failures.get(key)?.message;
  }

  prepare(key: string, request: TakeClipRequest, stamp: string | null, signal?: AbortSignal): Promise<boolean>
  {
    if (this.clips.has(key) || this.failures.has(key)) {
      return Promise.resolve(false);
    }

    return this.wait(this.running.get(key) ?? this.launch(key, request, stamp), signal);
  }

  keep(takes: ReadonlySet<string>): void
  {
    for (const [key, failure] of this.failures) {
      if (!takes.has(failure.sha256)) {
        this.failures.delete(key);
      }
    }

    for (const job of [...this.running.values()].filter((candidate) => !takes.has(candidate.sha256))) {
      this.port.cancelTakeClip(job.id).catch(() => undefined);
    }
  }

  reset(): void
  {
    for (const job of this.running.values()) {
      this.port.cancelTakeClip(job.id).catch(() => undefined);
    }

    this.running.clear();
    this.failures.clear();
    this.clips.clear();
  }

  private launch(key: string, request: TakeClipRequest, stamp: string | null): TakeClipJob
  {
    const id = `clip-${(this.next += 1)}`;

    const done = this.port.prepareTakeClip(request, id)
      .then((prepared) => {
        if (!this.holds(stamp, request.sha256)) {
          return false;
        }

        this.clips.set(key, prepared);
        TakeClipPreparations.bound(this.clips, TAKE_KEPT_CLIPS);
        this.settled();

        return true;
      }, (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);

        if (!this.holds(stamp, request.sha256) || message === "cancelled") {
          return false;
        }

        this.failures.set(key, { sha256: request.sha256, message });
        TakeClipPreparations.bound(this.failures, TAKE_KEPT_FAILURES);
        this.settled();

        return true;
      })
      .finally(() => {
        if (this.running.get(key)?.id === id) {
          this.running.delete(key);
        }
      });

    const job: TakeClipJob = { id, sha256: request.sha256, done, waiters: 0 };

    this.running.set(key, job);

    return job;
  }

  private wait(job: TakeClipJob, signal?: AbortSignal): Promise<boolean>
  {
    job.waiters += 1;

    return new Promise<boolean>((resolve, reject) => {
      let left = false;

      const leave = (): void => {
        if (!left) {
          left = true;
          job.waiters -= 1;
          signal?.removeEventListener("abort", abort);
        }
      };

      const abort = (): void => {
        leave();

        if (job.waiters === 0) {
          this.port.cancelTakeClip(job.id).catch(() => undefined);
        }

        reject(signal?.reason instanceof Error ? signal.reason : new Error("stopped"));
      };

      if (signal?.aborted === true) {
        abort();

        return;
      }

      signal?.addEventListener("abort", abort);

      job.done.then((value) => {
        leave();
        resolve(value);
      }, (error: unknown) => {
        leave();
        reject(error instanceof Error ? error : new Error(String(error)));
      });
    });
  }

  static bound<T>(map: Map<string, T>, size: number): void
  {
    for (const old of map.keys()) {
      if (map.size <= size) {
        return;
      }

      map.delete(old);
    }
  }
}
