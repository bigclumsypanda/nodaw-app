import { describe, expect, it } from "vitest";

import type { McpServerConfig } from "@/Application/Mcp/Interfaces/McpServerConfig";
import type { McpToolDescriptor } from "@/Application/Mcp/Interfaces/McpToolDescriptor";
import type { RemoteMcpSnapshot } from "@/Application/Mcp/Interfaces/RemoteMcpSnapshot";
import { RemoteMcpManager } from "@/Application/Mcp/Models/RemoteMcpManager";

import { FakeMcpClientFactory } from "@test/Fakes/FakeMcpClientFactory";
import { FakeMcpSecretStore } from "@test/Fakes/FakeMcpSecretStore";

const TOOL: McpToolDescriptor = { name: "list_tasks", description: "List tasks", inputSchema: { type: "object" }, readOnly: null };

function config(overrides: Partial<McpServerConfig> = {}): McpServerConfig
{
  return FakeMcpClientFactory.serverConfig(overrides);
}

describe("RemoteMcpManager", () => {
  it("connects enabled servers and binds namespaced tools", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });

    const snapshot = await manager.activate("project-1", [config()]);

    expect(snapshot.projectId).toBe("project-1");
    expect(snapshot.servers[0]).toMatchObject({ status: "connected", serverName: "fake", registeredToolCount: 1 });
    expect(manager.bindings().map((binding) => binding.modelName)).toEqual(["mcp_server_list_tasks"]);
  });

  it("marks a bearer server failed when its secret is missing", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });

    const snapshot = await manager.activate("project-1", [config({ authMode: "bearer", secretRef: "token" })]);

    expect(snapshot.servers[0]?.status).toBe("error");
    expect(snapshot.servers[0]?.message).toBe("auth-failed");
    expect(factory.connections).toBe(0);
    expect(manager.bindings()).toEqual([]);
  });

  it("routes a tool call back to the owning client", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });
    await manager.activate("project-1", [config()]);

    const binding = manager.bindings()[0]!;
    const result = await binding.call({ query: "x" }, undefined);

    expect(result.content).toEqual([{ type: "text", text: "ok" }]);
    expect(factory.clients[0]?.calls).toEqual([{ name: "list_tasks", args: { query: "x" }, signal: undefined }]);
  });

  it("closes the previous project's clients on switch", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });
    await manager.activate("project-1", [config()]);

    await manager.activate("project-2", [config()]);

    expect(factory.clients[0]?.closed).toBe(true);
    expect(manager.snapshot().projectId).toBe("project-2");
  });

  it("rebuilds bindings when the server advertises a tool-list change", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });
    await manager.activate("project-1", [config()]);

    factory.handlers[0]?.onToolsChanged([TOOL, { ...TOOL, name: "create_task" }]);

    expect(manager.bindings().map((binding) => binding.toolName)).toEqual(["list_tasks", "create_task"]);
  });

  it("keeps the same tool name namespaced apart across servers", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);

    factory.toolSets = [[TOOL], [TOOL]];

    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });

    const snapshot = await manager.activate("project-1", [
      config({ id: "server-a", stableKey: "alpha" }),
      config({ id: "server-b", stableKey: "beta" }),
    ]);

    expect(manager.bindings().map((binding) => binding.modelName)).toEqual([
      "mcp_alpha_list_tasks",
      "mcp_beta_list_tasks",
    ]);

    expect(snapshot.issues).toEqual([]);
  });

  it("publishes snapshots to subscribers on connect and project switch", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });
    const snapshots: RemoteMcpSnapshot[] = [];
    const unsubscribe = manager.subscribe((snapshot) => snapshots.push(snapshot));

    await manager.activate("project-1", [config()]);
    await manager.activate("project-2", [config()]);
    unsubscribe();

    expect(snapshots.at(-1)?.projectId).toBe("project-2");
    expect(snapshots.length).toBeGreaterThanOrEqual(2);
  });

  it("reports a failed connection without throwing", async () => {
    const factory = new FakeMcpClientFactory([TOOL]);
    factory.failure = new Error("Bearer sk-secret was rejected");
    const manager = new RemoteMcpManager({ clientFactory: factory, secretStore: new FakeMcpSecretStore() });

    const snapshot = await manager.activate("project-1", [config()]);

    expect(snapshot.servers[0]?.status).toBe("error");
    expect(snapshot.servers[0]?.message).not.toContain("sk-secret");
  });
});
