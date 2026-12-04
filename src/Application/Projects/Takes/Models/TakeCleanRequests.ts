import type { TakeClipJobs } from "@/Application/Audio/Interfaces/TakeClipJobs";

import { TAKE_CLEAN_WAIT_MS } from "../Config/TakeClipStoreConfig";
import type { TakeAnalyses } from "./TakeAnalyses";

export class TakeCleanRequests
{
  private readonly takes: TakeAnalyses;
  private readonly asked = new Map<string, "pending" | "asked" | "blocked">();
  private readonly pending = new Map<string, Promise<void>>();
  private generation = 0;

  constructor(takes: TakeAnalyses)
  {
    this.takes = takes;
  }

  ask(spans: TakeClipJobs["clean"]): Promise<void>
  {
    const bySha = new Map<string, { key: string; start: number; end: number }[]>();

    for (const span of spans) {
      const key = `${span.sha256}:${span.start.toFixed(1)}:${span.end.toFixed(1)}`;

      if (!this.asked.has(key)) {
        this.asked.set(key, "pending");
        bySha.set(span.sha256, [...(bySha.get(span.sha256) ?? []), { key, start: span.start, end: span.end }]);
      }
    }

    for (const [sha256, wanted] of bySha) {
      const generation = this.generation;

      const acknowledged = this.takes.requestCleanVocals(sha256, wanted.map(({ start, end }) => ({ start, end }))).then(() => {
        if (generation !== this.generation) {
          return;
        }

        const refused = this.refused(sha256);

        for (const { key } of wanted) {
          this.asked.set(key, refused ? "blocked" : "asked");
        }
      }, (error: unknown) => {
        console.warn("[nodaw] clean vocal request failed", error);

        if (generation !== this.generation) {
          return;
        }

        for (const { key } of wanted) {
          this.asked.delete(key);
        }
      });

      const earlier = this.pending.get(sha256) ?? Promise.resolve();

      this.pending.set(sha256, earlier.then(() => acknowledged));
    }

    return Promise.all([...new Set(spans.map((span) => span.sha256))].map((sha256) => this.pending.get(sha256) ?? Promise.resolve())).then(() => undefined);
  }

  async settled(spans: TakeClipJobs["clean"], signal?: AbortSignal): Promise<readonly string[]>
  {
    const shas = [...new Set(spans.map((span) => span.sha256))];
    const busy = (): boolean => shas.some((sha256) => ["queued", "running"].includes(this.takes.cleanState(sha256).status.state));

    await new Promise<void>((resolve, reject) => {
      let acknowledged = false;
      let finished = false;

      const finish = (stopped: boolean): void => {
        if (finished) {
          return;
        }

        finished = true;
        clearTimeout(timer);
        stop();
        signal?.removeEventListener("abort", abort);

        if (stopped) {
          reject(signal?.reason instanceof Error ? signal.reason : new Error("stopped"));
        } else {
          resolve();
        }
      };

      const abort = (): void => finish(true);

      const check = (): void => {
        if (acknowledged && !busy()) {
          finish(false);
        }
      };

      const timer = setTimeout(() => finish(false), TAKE_CLEAN_WAIT_MS);
      const stop = this.takes.subscribe(check);

      signal?.addEventListener("abort", abort);

      if (signal?.aborted === true) {
        abort();

        return;
      }

      void this.ask(spans).then(() => {
        acknowledged = true;
        check();
      });
    });

    return shas;
  }

  retry(): boolean
  {
    const blocked = [...this.asked].filter(([key, state]) => state === "blocked" || (state === "asked" && this.refused(key.split(":")[0] ?? ""))).map(([key]) => key);

    for (const key of blocked) {
      this.asked.delete(key);
    }

    return blocked.length > 0;
  }

  clear(): void
  {
    this.generation += 1;
    this.asked.clear();
    this.pending.clear();
  }

  private refused(sha256: string): boolean
  {
    return ["unavailable", "failed", "idle"].includes(this.takes.cleanState(sha256).status.state);
  }
}
