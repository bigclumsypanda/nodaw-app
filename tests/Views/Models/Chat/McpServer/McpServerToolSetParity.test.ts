import { describe, expect, it } from "vitest";

import { AGENT_TOOL_NAMES, MCP_FILE_TOOL_NAMES, MCP_MUSIC_TOOL_NAMES, MCP_PROJECT_TOOL_NAMES } from "@/Application/Agents/Config/AgentToolNames";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { McpServerToolSetProvider } from "@/Views/Models/Chat/McpServer/McpServerToolSetProvider";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

describe("MCP tool-set parity", () => {
  it("serves the shared catalog plus MCP-only tools with identical schemas", async () => {
    const projectFiles = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    projectFiles.createProject("Parity");
    projectFiles.update(SongScores.with(projectFiles, EXAMPLE_SCORE), "seed", "test");

    const provider = new McpServerToolSetProvider({
      getProject: () => projectFiles.get(),
      projectFiles,
    });

    const toolSet = await provider.resolve();
    const names = toolSet.tools.map((entry) => entry.name);

    expect(names).toEqual(["get_project_context", ...AGENT_TOOL_NAMES, ...MCP_MUSIC_TOOL_NAMES, ...MCP_PROJECT_TOOL_NAMES, ...MCP_FILE_TOOL_NAMES]);

    for (const entry of toolSet.tools) {
      expect(entry.description.length, entry.name).toBeGreaterThan(10);
      expect(entry.inputSchema, entry.name).toBeTypeOf("object");
    }
  });
});
