import type { ContentProgress } from "@/Application/Ports/Interfaces/ContentProgress";
import type { PluginInstallProgress } from "@/Application/Ports/Interfaces/PluginInstallProgress";

import type { StudioSetupRunState } from "../Interfaces/StudioSetupRunState";
import type { StudioSetupStatus } from "../Interfaces/StudioSetupStatus";
import type { StudioSetupTargets } from "../Interfaces/StudioSetupTargets";

export class StudioSetupRunner
{
  private state: StudioSetupRunState = { items: new Map(), running: false, stopped: false };
  private readonly listeners = new Set<() => void>();
  private queue: string[] = [];
  private acceptedTerms = false;
  private current: string | null = null;
  private stopped = false;
  private readonly targets: StudioSetupTargets;

  constructor(targets: StudioSetupTargets)
  {
    this.targets = targets;
  }

  snapshot(): StudioSetupRunState
  {
    return this.state;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }

  async connect(): Promise<() => void>
  {
    const stops = await Promise.all([
      this.targets.listenForPackProgress((progress) => this.packProgress(progress)),
      this.targets.listenForPluginProgress((progress) => this.pluginProgress(progress)),
    ]);

    return () => stops.forEach((stop) => stop());
  }

  async start(keys: readonly string[], acceptedTerms: boolean): Promise<void>
  {
    const fresh = keys.filter((key) => !this.queue.includes(key) && key !== this.current);

    this.acceptedTerms = this.acceptedTerms || acceptedTerms;
    this.queue.push(...fresh);
    this.stopped = false;

    const items = new Map(this.state.items);

    for (const key of fresh) {
      items.set(key, { state: "queued", done: 0, total: 0, error: null });
    }

    this.update({ items });

    if (this.state.running) {
      await this.saved();

      return;
    }

    await this.run();
  }

  clearFinished(): void
  {
    if (!this.state.running && !this.state.stopped && this.state.items.size > 0) {
      this.update({ items: new Map() });
    }
  }

  abandon(): void
  {
    if (this.state.running) {
      return;
    }

    this.queue = [];
    this.stopped = false;
    this.update({ items: new Map(), stopped: false });
  }

  async retry(key: string): Promise<void>
  {
    await this.start([key], this.acceptedTerms);
  }

  async cancel(): Promise<void>
  {
    this.stopped = true;

    const key = this.current;

    if (key === null) {
      return;
    }

    const { kind, id } = StudioSetupRunner.parse(key);

    await (kind === "pack" ? this.targets.cancelPack(id) : this.targets.cancelPlugin(id));
  }

  private async run(): Promise<void>
  {
    this.update({ running: true, stopped: false });

    while (this.queue.length > 0 && !this.stopped) {
      const key = this.queue.shift() ?? "";

      this.current = key;
      await this.saved();
      await this.step(key);
    }

    this.current = null;
    await this.saved();
    this.update({ running: false, stopped: this.stopped });
  }

  private async step(key: string): Promise<void>
  {
    if (this.stopped) {
      this.keep(key);

      return;
    }

    this.status(key, { state: "running", done: 0, total: 0, error: null });

    try {
      const outcome = await this.install(key);

      if (outcome === "cancelled") {
        this.keep(key);

        return;
      }

      this.status(key, { state: "done", done: 0, total: 0, error: null });
    } catch (error) {
      if (this.stopped) {
        this.keep(key);

        return;
      }

      this.status(key, { state: "failed", done: 0, total: 0, error: error instanceof Error ? error.message : String(error) });
    }
  }

  private keep(key: string): void
  {
    this.queue.unshift(key);
    this.status(key, { state: "stopped", done: 0, total: 0, error: null });
  }

  private install(key: string): Promise<"installed" | "cancelled">
  {
    const { kind, id } = StudioSetupRunner.parse(key);

    return kind === "pack" ? this.targets.downloadPack(id, this.acceptedTerms) : this.targets.installPlugin(id, this.acceptedTerms);
  }

  private saved(): Promise<void>
  {
    const keys = this.stopped ? [] : [...(this.current === null ? [] : [this.current]), ...this.queue];

    return this.targets.savePending({ keys, acceptedTerms: keys.length > 0 && this.acceptedTerms });
  }

  private packProgress(progress: ContentProgress): void
  {
    if (progress.phase === "download") {
      this.progress(`pack:${progress.id}`, progress.done, progress.total);
    }
  }

  private pluginProgress(progress: PluginInstallProgress): void
  {
    if (progress.phase === "download") {
      this.progress(`plugin:${progress.id}`, progress.done, progress.total);
    }
  }

  private progress(key: string, done: number, total: number): void
  {
    if (this.state.items.get(key)?.state === "running") {
      this.status(key, { state: "running", done, total, error: null });
    }
  }

  private status(key: string, status: StudioSetupStatus): void
  {
    const items = new Map(this.state.items);

    items.set(key, status);
    this.update({ items });
  }

  private update(change: Partial<StudioSetupRunState>): void
  {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  private static parse(key: string): { readonly kind: "pack" | "plugin"; readonly id: string }
  {
    const [kind = "", id = ""] = key.split(/:(.*)/su);

    return { kind: kind === "plugin" ? "plugin" : "pack", id };
  }
}
