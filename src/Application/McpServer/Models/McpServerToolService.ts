import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { PiToolArgumentNormalizer } from "@/Application/Agents/Pi/Models/PiToolArgumentNormalizer";
import { NoDawToolExecutorFactory } from "@/Application/Agents/Tools/NoDawToolExecutorFactory";
import type { CallRequest } from "@/Application/McpServer/Types/CallRequest";
import type { McpServerHostReply } from "@/Application/Ports/Types/McpServerHostReply";
import type { McpServerHostRequest } from "@/Application/Ports/Types/McpServerHostRequest";

import { MCP_SERVER_AGENT_ID, MCP_SERVER_EDIT_LOCK_IDLE_MS } from "../Config/McpServerConfig";
import type { McpServerCallContext } from "../Interfaces/McpServerCallContext";
import type { McpServerCallResult } from "../Interfaces/McpServerCallResult";
import type { McpServerToolServiceDependencies } from "../Interfaces/McpServerToolServiceDependencies";
import type { McpServerToolSet } from "../Interfaces/McpServerToolSet";
import { McpServerEditLockHold } from "./McpServerEditLockHold";
import { McpServerResultMapper } from "./McpServerResultMapper";

// Calls run one at a time: MCP clients may send requests in parallel, but mutations must never interleave.
export class McpServerToolService
{
  private readonly dependencies: McpServerToolServiceDependencies;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly hold: McpServerEditLockHold | null;
  private readonly ownCalls = new Map<string, AbortController>();

  constructor(dependencies: McpServerToolServiceDependencies)
  {
    this.dependencies = dependencies;
    this.hold = dependencies.editLock === undefined ? null : new McpServerEditLockHold(dependencies.editLock, MCP_SERVER_EDIT_LOCK_IDLE_MS);
  }

  async handle(request: McpServerHostRequest): Promise<McpServerHostReply | null>
  {
    if (request.kind === "cancelCall") {
      this.ownCalls.get(request.requestId)?.abort();

      return null;
    }

    const controller = new AbortController();

    if (request.kind === "listTools") {
      return this.dispatch(request, null, controller.signal);
    }

    // A call belongs to the project open when it arrived: waiting in the queue does not move it to another.
    const accepted = request.kind === "callTool" ? this.enabledTools() : null;

    accepted?.catch(() => undefined);

    if (request.kind === "callTool") {
      this.ownCalls.set(request.requestId, controller);
    }

    const task = this.queue.then(() => this.dispatch(request, accepted, controller.signal));
    this.queue = task.catch(() => undefined);

    try {
      return await task;
    } finally {
      if (request.kind === "callTool") {
        this.ownCalls.delete(request.requestId);
      }
    }
  }

  cancelAllCalls(): void
  {
    for (const controller of this.ownCalls.values()) {
      controller.abort();
    }
  }

  private async dispatch(request: Exclude<McpServerHostRequest, { kind: "cancelCall" }>, accepted: Promise<McpServerToolSet> | null, signal: AbortSignal): Promise<McpServerHostReply>
  {
    if (signal.aborted) {
      return { status: "ok", value: McpServerResultMapper.error("The call was canceled.") };
    }

    try {
      const toolSet = await (accepted ?? this.enabledTools());

      if (request.kind === "listTools") {
        return { status: "ok", value: toolSet.tools.map((tool) => McpServerResultMapper.toDescriptor(tool)) };
      }

      if (!this.isEnabled(request.name)) {
        return { status: "ok", value: McpServerResultMapper.error(`tool '${request.name}' is switched off in NoDAW's MCP server settings`) };
      }

      return { status: "ok", value: await this.callTool(toolSet, request, signal) };
    } catch (error) {
      return { status: "failed", message: error instanceof Error ? error.message : "NoDAW could not handle the MCP request" };
    }
  }

  private async enabledTools(): Promise<McpServerToolSet>
  {
    const toolSet = await this.dependencies.resolveToolSet();

    return { ...toolSet, tools: toolSet.tools.filter((tool) => this.isEnabled(tool.name)) };
  }

  private isEnabled(name: string): boolean
  {
    return this.dependencies.isToolEnabled?.(name) ?? true;
  }

  private async callTool(toolSet: McpServerToolSet, request: CallRequest, signal: AbortSignal): Promise<McpServerCallResult>
  {
    const call: McpServerCallContext = { callId: this.createCallId(), clientName: request.clientName ?? null };

    const executor = NoDawToolExecutorFactory.create(toolSet.tools, {
      contextKey: toolSet.contextKey,
      isCurrent: toolSet.isCurrent,
      ...(request.remote === true ? { remote: true } : {}),
      getStepNumber: () => 1,
      ...(toolSet.scoreRevision === undefined ? {} : { scoreRevision: toolSet.scoreRevision }),
      emit: (event) => this.dependencies.onEvent(event, call),
      createBase: () => ({ agentId: MCP_SERVER_AGENT_ID, mode: "music-assistant" as const, contextKey: toolSet.contextKey, turnId: call.callId }),
    });

    const input = McpServerToolService.normalizeArguments(toolSet.tools, request);

    const hold = toolSet.tools.find((tool) => tool.name === request.name)?.kind === "mutation" ? this.hold : null;

    hold?.enter();

    try {
      return McpServerResultMapper.toCallResult(await executor.execute(request.name, input, call.callId, signal));
    } catch (error) {
      return McpServerResultMapper.error(error instanceof Error ? error.message : "tool execution failed");
    } finally {
      hold?.leave();
    }
  }

  private static normalizeArguments(tools: readonly NoDawBoundTool[], request: CallRequest): unknown
  {
    const tool = tools.find((candidate) => candidate.name === request.name);

    if (tool === undefined) {
      return request.arguments;
    }

    return PiToolArgumentNormalizer.normalize(request.arguments ?? {}, tool.inputSchema);
  }

  private createCallId(): string
  {
    return this.dependencies.createCallId?.() ?? crypto.randomUUID();
  }
}
