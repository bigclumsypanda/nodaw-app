import type { RenderAheadTrack } from "../Interfaces/RenderAheadTrack";

export class RenderAheadDemands
{
  private readonly tracks = new Map<string, { readonly track: RenderAheadTrack; count: number }>();
  private readonly waiters = new Map<string, Set<() => void>>();

  add(track: RenderAheadTrack): void
  {
    const key = track.request.key;
    const entry = this.tracks.get(key);

    if (entry === undefined) {
      this.tracks.set(key, { track, count: 1 });
    } else {
      entry.count += 1;
    }
  }

  release(key: string): void
  {
    const entry = this.tracks.get(key);

    if (entry !== undefined && (entry.count -= 1) <= 0) {
      this.tracks.delete(key);
    }
  }

  has(key: string): boolean
  {
    return this.tracks.has(key);
  }

  list(): RenderAheadTrack[]
  {
    return [...this.tracks.values()].map((entry) => entry.track);
  }

  wait(key: string): { readonly done: Promise<void>; leave(): void }
  {
    let wake: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (wake = resolve));
    const waiting = this.waiters.get(key) ?? new Set<() => void>();

    waiting.add(wake);
    this.waiters.set(key, waiting);

    return {
      done,
      leave: () => {
        waiting.delete(wake);

        if (waiting.size === 0 && this.waiters.get(key) === waiting) {
          this.waiters.delete(key);
        }
      },
    };
  }

  static within(work: Promise<unknown>, ms: number, signal?: AbortSignal): Promise<void>
  {
    signal?.throwIfAborted();

    return new Promise<void>((resolve, reject) => {
      const finish = (error?: unknown): void => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);

        if (error === undefined) {
          resolve();
        } else {
          reject(error instanceof Error ? error : new Error("the wait for the prepared tracks stopped"));
        }
      };

      const abort = (): void => finish(signal?.reason ?? new Error("aborted"));
      const timer = setTimeout(() => finish(), ms);

      signal?.addEventListener("abort", abort, { once: true });
      work.then(() => finish(), finish);
    });
  }

  settle(key: string): void
  {
    const waiting = this.waiters.get(key);

    this.waiters.delete(key);

    for (const resolve of waiting ?? []) {
      resolve();
    }
  }
}
