import { MCP_MAX_SERVERS_PER_PROJECT } from "../Config/McpConfig";
import type { McpServerConfig } from "../Interfaces/McpServerConfig";
import type { McpToolBinding } from "../Interfaces/McpToolBinding";
import type { McpToolDescriptor } from "../Interfaces/McpToolDescriptor";
import type { RemoteMcpManager as RemoteMcpManagerContract } from "../Interfaces/RemoteMcpManager";
import type { RemoteMcpManagerDependencies } from "../Interfaces/RemoteMcpManagerDependencies";
import type { RemoteMcpSnapshot } from "../Interfaces/RemoteMcpSnapshot";
import { McpErrorSanitizer } from "./McpErrorSanitizer";
import type { McpServerRuntime } from "./McpServerRuntime";
import { RemoteMcpRegistry } from "./RemoteMcpRegistry";

export class RemoteMcpManager implements RemoteMcpManagerContract
{
  private readonly dependencies: RemoteMcpManagerDependencies;
  private readonly listeners = new Set<(snapshot: RemoteMcpSnapshot) => void>();
  private generation = 0;
  private activeProjectId: string | null = null;
  private runtimes: readonly McpServerRuntime[] = [];
  private bindingsCache: readonly McpToolBinding[] = [];
  private snapshotCache: RemoteMcpSnapshot = { projectId: null, servers: [], issues: [] };

  constructor(dependencies: RemoteMcpManagerDependencies)
  {
    this.dependencies = dependencies;
  }

  async activate(projectId: string, servers: readonly McpServerConfig[]): Promise<RemoteMcpSnapshot>
  {
    await this.deactivate();

    const generation = this.generation;

    this.activeProjectId = projectId;

    const runtimes = await Promise.all(servers.slice(0, MCP_MAX_SERVERS_PER_PROJECT).map((config) => this.connect(config, generation)));

    if (generation !== this.generation) {
      await this.closeRuntimes(runtimes);

      return this.snapshotCache;
    }

    this.runtimes = runtimes;

    return this.rebuild();
  }

  async refresh(projectId: string): Promise<RemoteMcpSnapshot>
  {
    if (projectId !== this.activeProjectId) {
      return this.snapshotCache;
    }

    await Promise.all(this.runtimes.map((runtime) => this.reloadTools(runtime)));

    return this.rebuild();
  }

  snapshot(): RemoteMcpSnapshot
  {
    return this.snapshotCache;
  }

  bindings(): readonly McpToolBinding[]
  {
    return this.bindingsCache;
  }

  subscribe(listener: (snapshot: RemoteMcpSnapshot) => void): () => void
  {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  async deactivate(): Promise<void>
  {
    this.generation += 1;

    const runtimes = this.runtimes;

    this.runtimes = [];
    this.activeProjectId = null;
    this.bindingsCache = [];
    this.snapshotCache = { projectId: null, servers: [], issues: [] };

    await this.closeRuntimes(runtimes);
    this.publish();
  }

  private async connect(config: McpServerConfig, generation: number): Promise<McpServerRuntime>
  {
    const runtime: McpServerRuntime = {
      config,
      status: "connecting",
      client: null,
      serverName: null,
      serverVersion: null,
      protocolVersion: null,
      tools: [],
      message: null,
    };

    const authToken = await this.resolveToken(config);

    if (config.authMode === "bearer" && authToken === null) {
      runtime.status = "error";
      runtime.message = "auth-failed";

      return runtime;
    }

    try {
      const client = await this.dependencies.clientFactory.connect({ config, authToken }, {
        onToolsChanged: (tools) => this.handleToolsChanged(runtime, tools, generation),
        onError: (error) => this.handleError(runtime, error, generation, authToken),
        onClosed: () => this.handleClosed(runtime, generation),
      });

      runtime.client = client;
      runtime.status = "connected";
      runtime.serverName = client.handshake.serverName;
      runtime.serverVersion = client.handshake.serverVersion;
      runtime.protocolVersion = client.handshake.protocolVersion;
      runtime.tools = await client.listTools();
    } catch (error) {
      runtime.status = "error";
      runtime.message = McpErrorSanitizer.message(error, [authToken]);
    }

    return runtime;
  }

  private async resolveToken(config: McpServerConfig): Promise<string | null>
  {
    if (config.authMode !== "bearer" || config.secretRef === null) {
      return null;
    }

    return this.dependencies.secretStore.read(config.secretRef);
  }

  private handleToolsChanged(runtime: McpServerRuntime, tools: readonly McpToolDescriptor[], generation: number): void
  {
    if (generation !== this.generation) {
      return;
    }

    runtime.tools = tools;
    this.rebuild();
  }

  private handleError(runtime: McpServerRuntime, error: Error, generation: number, authToken: string | null): void
  {
    if (generation !== this.generation) {
      return;
    }

    runtime.status = "error";
    runtime.message = McpErrorSanitizer.message(error, [authToken]);
    this.rebuild();
  }

  private handleClosed(runtime: McpServerRuntime, generation: number): void
  {
    if (generation !== this.generation) {
      return;
    }

    runtime.status = "disconnected";
    runtime.client = null;
    this.rebuild();
  }

  private async reloadTools(runtime: McpServerRuntime): Promise<void>
  {
    if (runtime.status !== "connected" || runtime.client === null) {
      return;
    }

    try {
      runtime.tools = await runtime.client.listTools();
    } catch (error) {
      const authToken = await this.resolveToken(runtime.config);

      runtime.status = "error";
      runtime.message = McpErrorSanitizer.message(error, [authToken]);
    }
  }

  private rebuild(): RemoteMcpSnapshot
  {
    const { bindings, issues } = RemoteMcpRegistry.buildBindings(this.runtimes);

    this.bindingsCache = bindings;
    this.snapshotCache = RemoteMcpRegistry.snapshot(this.activeProjectId, this.runtimes, bindings, issues);
    this.publish();

    return this.snapshotCache;
  }

  private publish(): void
  {
    for (const listener of this.listeners) {
      listener(this.snapshotCache);
    }
  }

  private async closeRuntimes(runtimes: readonly McpServerRuntime[]): Promise<void>
  {
    await Promise.all(runtimes.map((runtime) => RemoteMcpManager.closeRuntime(runtime)));
  }

  private static async closeRuntime(runtime: McpServerRuntime): Promise<void>
  {
    const client = runtime.client;

    runtime.client = null;
    runtime.status = "disconnected";

    if (client === null) {
      return;
    }

    try {
      await client.close();
    } catch {
    }
  }
}
