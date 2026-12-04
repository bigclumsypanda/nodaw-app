import type { RenderAheadPort, RenderAheadUsage } from "@/Application/Ports/Interfaces/RenderAheadPort";

export class RenderAheadDisk
{
  private readonly port: RenderAheadPort | null;
  private readonly listeners = new Set<() => void>();
  readonly project: () => string | null;

  constructor(port: RenderAheadPort | null, project: () => string | null)
  {
    this.port = port;
    this.project = project;
  }

  usage(): Promise<RenderAheadUsage>
  {
    return this.port?.renderAheadUsage(this.project()) ?? Promise.resolve({ bytes: 0, projectBytes: null });
  }

  async lease(paths: readonly string[]): Promise<() => void>
  {
    const keys = paths.flatMap((path) => /^@bounced\/([0-9a-f]{64})\.wav$/u.exec(path)?.[1] ?? []);
    const port = this.port;

    if (keys.length === 0 || port?.leaseRenderAhead === undefined) {
      return () => undefined;
    }

    const lease = await port.leaseRenderAhead(keys);

    return () => void port.releaseRenderAhead?.(lease).catch(() => undefined);
  }

  async clear(): Promise<RenderAheadUsage>
  {
    const left = await (this.port?.clearRenderAhead(this.project()) ?? Promise.resolve({ bytes: 0, projectBytes: null }));

    this.changed();

    return left;
  }

  changed(): void
  {
    for (const listener of this.listeners) {
      listener();
    }
  }

  subscribe(listener: () => void): () => void
  {
    this.listeners.add(listener);

    return () => this.listeners.delete(listener);
  }
}
