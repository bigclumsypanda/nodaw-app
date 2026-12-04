import type { PluginInstanceTelemetry } from "@/Application/Ports/Interfaces/PluginInstanceTelemetry";

export class PluginTelemetryStore
{
  private byNode = new Map<string, PluginInstanceTelemetry>();
  private latest: readonly PluginInstanceTelemetry[] = [];
  private signature = "";
  private readonly listeners = new Set<() => void>();

  update(instances: readonly PluginInstanceTelemetry[]): void
  {
    const signature = JSON.stringify(instances.map((entry) => [entry.node, entry.instance, entry.misses, entry.crashed, Math.round(entry.cpuPercent), entry.warning, entry.loading]));

    if (signature === this.signature) {
      return;
    }

    this.signature = signature;
    this.latest = instances;
    this.byNode = new Map();

    for (const entry of [...instances].sort((left, right) => left.instance - right.instance)) {
      if (entry.node !== null) {
        this.byNode.set(entry.node, entry);
      }
    }

    for (const listener of this.listeners) {
      listener();
    }
  }

  all(): readonly PluginInstanceTelemetry[]
  {
    return this.latest;
  }

  loading(): readonly string[]
  {
    return [...new Set(this.latest.filter((entry) => entry.loading).map((entry) => entry.pluginId))];
  }

  of(node: string): PluginInstanceTelemetry | null
  {
    return this.byNode.get(node) ?? null;
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }
}
