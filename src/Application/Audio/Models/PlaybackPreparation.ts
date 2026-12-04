import type { PlanPluginNode } from "@/Application/Audio/Interfaces/PlanPluginNode";
import type { PlaybackPreparationState } from "@/Application/Audio/Interfaces/PlaybackPreparationState";
import type { PluginStart } from "@/Application/Audio/Interfaces/PluginStart";

export class PlaybackPreparation
{
  private snapshot: PlaybackPreparationState = { active: 0, finished: 0, plugins: [] };
  private readonly listeners = new Set<() => void>();

  state(): PlaybackPreparationState
  {
    return this.snapshot;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  async track<T>(work: () => Promise<T>): Promise<T>
  {
    this.change({ ...this.snapshot, active: this.snapshot.active + 1 });

    try {
      return await work();
    } finally {
      this.change({ ...this.snapshot, active: this.snapshot.active - 1, finished: this.snapshot.finished + 1 });
    }
  }

  expect(nodes: readonly PlanPluginNode[]): void
  {
    const now = performance.now();

    this.change({ ...this.snapshot, plugins: nodes.map((node) => ({ ...node, name: null, stage: "waiting", since: now })) });
  }

  started(node: string, name: string | null, stage: Exclude<PluginStart["stage"], "waiting">): void
  {
    if (!this.snapshot.plugins.some((plugin) => plugin.node === node)) {
      return;
    }

    const now = performance.now();
    const plugins = this.snapshot.plugins.map((plugin) => plugin.node === node ? { ...plugin, name: name ?? plugin.name, stage, since: now } : plugin);

    this.change({ ...this.snapshot, plugins });
  }

  private change(next: PlaybackPreparationState): void
  {
    this.snapshot = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}
