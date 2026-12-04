import { describe, expect, it } from "vitest";

import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { McpServerToolService } from "@/Application/McpServer/Models/McpServerToolService";
import { ProjectEditLock } from "@/Application/Projects/ProjectFiles/Models/ProjectEditLock";

function slowRender(seen: { started: boolean; aborted: boolean }): NoDawBoundTool
{
  return {
    name: "listen",
    kind: "read",
    description: "Render and analyze.",
    inputSchema: { type: "object", properties: {} },
    validate: (input) => ({ ok: true, value: input as Record<string, unknown> }),
    handle: (_input, context) =>
      new Promise((resolve) => {
        seen.started = true;

        context.signal?.addEventListener("abort", () => {
          seen.aborted = true;
          resolve({ ok: false, error: "stopped" });
        }, { once: true });
      }),
  };
}

describe("McpServerToolService", () => {
  it("stops a call the client gave up on, and the next call still runs", async () => {
    const seen = { started: false, aborted: false };

    const service = new McpServerToolService({
      resolveToolSet: () => Promise.resolve({ tools: [slowRender(seen)], contextKey: "p1", isCurrent: () => true }),
      onEvent: () => undefined,
    });

    const call = service.handle({ kind: "callTool", requestId: "mcp-1", name: "listen", arguments: {} });

    await expect.poll(() => seen.started).toBe(true);
    expect(await service.handle({ kind: "cancelCall", requestId: "mcp-1" })).toBeNull();
    expect(await call).toMatchObject({ status: "ok", value: { isError: true } });
    expect(seen.aborted).toBe(true);

    seen.started = false;
    const waiting = service.handle({ kind: "callTool", requestId: "mcp-2", name: "listen", arguments: {} });

    await expect.poll(() => seen.started).toBe(true);
    expect(await service.handle({ kind: "listTools", requestId: "mcp-list" })).toMatchObject({ status: "ok", value: [{ name: "listen" }] });
    service.cancelAllCalls();

    expect(await waiting).toMatchObject({ status: "ok", value: { isError: true } });
  });

  it("holds the user's edit lock for edits only, never for reads", async () => {
    const lock = new ProjectEditLock();

    const tool = (name: string, kind: NoDawBoundTool["kind"]): NoDawBoundTool => ({
      name,
      kind,
      description: name,
      inputSchema: { type: "object", properties: {} },
      validate: (input) => ({ ok: true, value: input as Record<string, unknown> }),
      handle: () => Promise.resolve({ ok: true, summary: `${name} done` }),
    });

    const service = new McpServerToolService({
      resolveToolSet: () => Promise.resolve({ tools: [tool("get_song", "read"), tool("set_mix", "mutation")], contextKey: "p1", isCurrent: () => true }),
      onEvent: () => undefined,
      editLock: lock,
    });

    await service.handle({ kind: "callTool", requestId: "mcp-3", name: "get_song", arguments: {} });

    expect(lock.state().locked).toBe(false);

    await service.handle({ kind: "callTool", requestId: "mcp-4", name: "set_mix", arguments: {} });

    expect(lock.state().locked).toBe(true);
  });
});
