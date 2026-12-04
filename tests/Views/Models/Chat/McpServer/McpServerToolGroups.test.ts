import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES, MCP_SERVER_ONLY_TOOL_NAMES, PROJECT_SKILL_TOOL_NAMES } from "@/Application/Agents/Config/AgentToolNames";
import { MCP_SERVER_TOOL_GROUPS } from "@/Views/Models/Chat/McpServer/Config/McpServerToolGroups";
import { MCP_SERVER_TOOL_CATALOGUE } from "@/Views/Models/Chat/McpServer/Config/McpServerToolPresets";

describe("MCP tool groups", () => {
  it("covers every tool exactly once", () => {
    expect([...MCP_SERVER_TOOL_CATALOGUE].sort()).toEqual([...MCP_SERVER_ONLY_TOOL_NAMES, ...AGENT_TOOL_NAMES, ...PROJECT_SKILL_TOOL_NAMES].sort());
    expect(new Set(MCP_SERVER_TOOL_CATALOGUE).size).toBe(MCP_SERVER_TOOL_CATALOGUE.length);
  });

  it("lets a user disable edits or listening independently", () => {
    const byId = new Map(MCP_SERVER_TOOL_GROUPS.map((group) => [group.id, group.tools]));

    expect(byId.get("read")).toEqual(["get_song", "read_track", "read_project_file", "find_sounds", "browse_sounds", "style_card"]);
    expect(byId.get("listen")).toEqual(["listen", "export", "export_to_project"]);
    expect(byId.get("edit")).not.toContain("get_song");
    expect(byId.get("read")).not.toContain("set_song");
  });
});
