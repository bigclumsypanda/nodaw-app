import { describe, expect, it } from "vitest";

import type { NoDawBoundTool } from "@/Application/Agents/Interfaces/NoDawBoundTool";
import { McpServerResultMapper } from "@/Application/McpServer/Models/McpServerResultMapper";

function tool(name: string, kind: NoDawBoundTool["kind"], hints?: NoDawBoundTool["hints"]): NoDawBoundTool
{
  return {
    name,
    kind,
    ...(hints === undefined ? {} : { hints }),
    description: `${name} tool`,
    inputSchema: { type: "object", properties: {} },
    validate: (input) => ({ ok: true, value: input as Record<string, unknown> }),
    handle: () => Promise.resolve({ ok: true }),
  };
}

describe("McpServerResultMapper", () => {
  it("takes the destructive and open-world hints from the tool's definition, not its name", () => {
    expect(McpServerResultMapper.toDescriptor(tool("get_layer", "read")).annotations).toEqual({ readOnlyHint: true, destructiveHint: false });
    expect(McpServerResultMapper.toDescriptor(tool("delete_layer", "mutation")).annotations).toEqual({ readOnlyHint: false, destructiveHint: false });
    expect(McpServerResultMapper.toDescriptor(tool("remove", "mutation", { destructive: true })).annotations).toEqual({ readOnlyHint: false, destructiveHint: true });
    expect(McpServerResultMapper.toDescriptor(tool("install", "mutation", { openWorld: true })).annotations).toEqual({ readOnlyHint: false, destructiveHint: false, openWorldHint: true });
  });

  it("returns summary, JSON payload and render image like the embedded agent sees them", () => {
    const result = McpServerResultMapper.toCallResult({
      ok: true,
      summary: "Rendered door",
      data: { layerId: "door", diagnostics: { ms: 4 }, image: { mediaType: "image/png", dataBase64: "AAAA" } },
    });

    expect(result).toEqual({
      isError: false,
      content: [
        { type: "text", text: 'Rendered door\n{"layerId":"door"}' },
        { type: "image", mimeType: "image/png", data: "AAAA" },
      ],
    });
  });

  it("forwards rendered audio as an MCP audio block", () => {
    const result = McpServerResultMapper.toCallResult({
      ok: true,
      summary: "Exported A#1",
      data: { format: "ogg", audio: { mediaType: "audio/ogg", dataBase64: "T2dnUw==" } },
    });

    expect(result).toEqual({
      isError: false,
      content: [
        { type: "text", text: 'Exported A#1\n{"format":"ogg"}' },
        { type: "audio", mimeType: "audio/ogg", data: "T2dnUw==" },
      ],
    });
  });

  it("maps failures to readable tool errors", () => {
    expect(McpServerResultMapper.toCallResult({ ok: false, error: "layer 'door' does not exist" })).toEqual({
      isError: true,
      content: [{ type: "text", text: "layer 'door' does not exist" }],
    });
  });
});
