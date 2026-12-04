import type { McpClientPort } from "../Interfaces/McpClientPort";
import type { McpServerRuntimeState } from "../Interfaces/McpServerRuntimeState";
import type { McpToolBinding } from "../Interfaces/McpToolBinding";
import type { McpToolIssue } from "../Interfaces/McpToolIssue";
import type { RemoteMcpSnapshot } from "../Interfaces/RemoteMcpSnapshot";
import type { McpServerRuntime } from "./McpServerRuntime";
import { McpToolCatalog } from "./McpToolCatalog";

export class RemoteMcpRegistry
{
  static buildBindings(runtimes: readonly McpServerRuntime[]): {
    readonly bindings: readonly McpToolBinding[];
    readonly issues: readonly McpToolIssue[];
  }
  {
    const bindings: McpToolBinding[] = [];
    const issues: McpToolIssue[] = [];
    const usedNames = new Set<string>();

    for (const runtime of runtimes) {
      if (runtime.status !== "connected" || runtime.client === null) {
        continue;
      }

      RemoteMcpRegistry.bindServerTools(runtime, runtime.client, usedNames, bindings, issues);
    }

    return { bindings, issues };
  }

  static snapshot(projectId: string | null, runtimes: readonly McpServerRuntime[], bindings: readonly McpToolBinding[], issues: readonly McpToolIssue[]): RemoteMcpSnapshot
  {
    const counts = RemoteMcpRegistry.countByServer(bindings);

    return {
      projectId,
      servers: runtimes.map((runtime) => RemoteMcpRegistry.toState(runtime, counts)),
      issues,
    };
  }

  private static bindServerTools(runtime: McpServerRuntime, client: McpClientPort, usedNames: Set<string>, bindings: McpToolBinding[], issues: McpToolIssue[]): void
  {
    const selection = McpToolCatalog.select({
      serverId: runtime.config.id,
      stableKey: runtime.config.stableKey,
      displayName: runtime.config.displayName,
      allowedTools: runtime.config.allowedTools,
      deniedTools: runtime.config.deniedTools,
      tools: runtime.tools,
      usedNames,
    });

    issues.push(...selection.issues);

    for (const registration of selection.registrations) {
      const tool = registration.tool;

      usedNames.add(registration.modelName);

      bindings.push({
        modelName: registration.modelName,
        serverId: runtime.config.id,
        serverDisplayName: runtime.config.displayName,
        toolName: tool.name,
        description: tool.description.length > 0 ? tool.description : `${tool.name} (remote MCP tool)`,
        inputSchema: tool.inputSchema,
        readOnly: tool.readOnly,
        call: (args, signal) => client.callTool({ name: tool.name, args, signal }),
      });
    }
  }

  private static countByServer(bindings: readonly McpToolBinding[]): ReadonlyMap<string, number>
  {
    const counts = new Map<string, number>();

    for (const binding of bindings) {
      counts.set(binding.serverId, (counts.get(binding.serverId) ?? 0) + 1);
    }

    return counts;
  }

  private static toState(runtime: McpServerRuntime, counts: ReadonlyMap<string, number>): McpServerRuntimeState
  {
    return {
      serverId: runtime.config.id,
      displayName: runtime.config.displayName,
      status: runtime.status,
      serverName: runtime.serverName,
      serverVersion: runtime.serverVersion,
      protocolVersion: runtime.protocolVersion,
      registeredToolCount: counts.get(runtime.config.id) ?? 0,
      message: runtime.message,
    };
  }
}
