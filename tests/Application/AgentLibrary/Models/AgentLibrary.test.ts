import { describe, expect, it } from "vitest";

import { AgentLibrary } from "@/Application/AgentLibrary/Models/AgentLibrary";
import type { ProjectMcpServerSnapshot } from "@/Domain/Project/Interfaces/ProjectMcpServerSnapshot";
import type { ProjectSkillSnapshot } from "@/Domain/Project/Interfaces/ProjectSkillSnapshot";

import { InMemoryAgentLibraryStore } from "@test/Fakes/InMemoryAgentLibraryStore";

const AT = "2026-10-22T00:00:00.000Z";

function skill(id: string, name: string): ProjectSkillSnapshot
{
  return { id, name, description: `About ${name}`, bodyMarkdown: "Body", enabled: true, position: 0, createdAt: AT, updatedAt: AT, resources: [] };
}

function server(id: string, stableKey: string): ProjectMcpServerSnapshot
{
  return {
    id,
    stableKey,
    displayName: stableKey,
    url: "https://mcp.example.com/mcp",
    enabled: true,
    transportPolicy: "streamable-http",
    authMode: "none",
    secretRef: null,
    timeoutMs: 30_000,
    allowedTools: null,
    deniedTools: [],
    createdAt: AT,
    updatedAt: AT,
  };
}

describe("AgentLibrary", () => {
  it("keeps the shared skills and servers across a restart and refuses a change a project file would refuse", async () => {
    const store = new InMemoryAgentLibraryStore();
    const library = new AgentLibrary(store, () => AT);

    await library.load();
    await library.update({ skills: [skill("s-1", "lofi")], mcpServers: [server("m-1", "web")] });

    const reopened = new AgentLibrary(store);

    await reopened.load();

    expect(reopened.get().skills.map((entry) => entry.name)).toEqual(["lofi"]);
    expect(reopened.get().mcpServers.map((entry) => entry.stableKey)).toEqual(["web"]);
    await expect(library.update({ skills: [skill("s-1", "lofi"), skill("s-2", "lofi")], mcpServers: [] })).rejects.toThrow();
    expect(library.get().skills).toHaveLength(1);
  });

  it("takes in an earlier project file's entries and keeps its own where it already holds them", async () => {
    const library = new AgentLibrary(new InMemoryAgentLibraryStore());

    await library.update({ skills: [skill("s-1", "lofi")], mcpServers: [] });
    await library.adopt({ skills: [{ ...skill("s-9", "lofi"), bodyMarkdown: "Other" }, skill("s-2", "trap")], mcpServers: [server("m-1", "web")] });

    expect(library.get().skills.map((entry) => [entry.name, entry.bodyMarkdown])).toEqual([["lofi", "Body"], ["trap", "Body"]]);
    expect(library.get().mcpServers.map((entry) => entry.stableKey)).toEqual(["web"]);
  });
});
