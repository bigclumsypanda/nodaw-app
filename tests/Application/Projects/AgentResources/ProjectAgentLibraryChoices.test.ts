import { describe, expect, it } from "vitest";

import { AGENT_LIBRARY_SCOPE_ID } from "@/Application/AgentLibrary/Config/AgentLibraryConfig";
import { AgentLibrary } from "@/Application/AgentLibrary/Models/AgentLibrary";
import { McpServiceFactory } from "@/Application/Mcp/Models/McpServiceFactory";
import { ProjectAgentResourcesServiceFactory } from "@/Application/Projects/AgentResources/ProjectAgentResourcesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";

import { FakeMcpClientFactory } from "@test/Fakes/FakeMcpClientFactory";
import { FakeMcpSecretStore } from "@test/Fakes/FakeMcpSecretStore";
import { InMemoryAgentLibraryStore } from "@test/Fakes/InMemoryAgentLibraryStore";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

function fixture()
{
  const library = new AgentLibrary(new InMemoryAgentLibraryStore());
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  const mcp = (repository: Parameters<typeof McpServiceFactory.create>[0]["repository"]) =>
    McpServiceFactory.create({ repository, clientFactory: new FakeMcpClientFactory([]), secretStore: new FakeMcpSecretStore() });

  return {
    library,
    files,
    shared: ProjectAgentResourcesServiceFactory.library(library),
    project: ProjectAgentResourcesServiceFactory.create(files, library),
    sharedMcp: mcp(ProjectAgentResourcesServiceFactory.libraryMcpRepository(library)),
    projectMcp: mcp(ProjectAgentResourcesServiceFactory.mcpRepository(files, library)),
  };
}

describe("the agent library seen from a project", () => {
  it("turns a shared skill off in one project only, as one Undo step of that project", async () => {
    const { files, shared, project } = fixture();

    await shared.saveSkill(AGENT_LIBRARY_SCOPE_ID, { name: "lofi", description: "Lo-fi moves", body: "Dusty drums.", enabled: true, resources: [] });

    const first = files.createProject("First");

    await project.setSkillEnabled(first.id, "lofi", false);

    expect((await project.listSkills(first.id)).map((skill) => skill.enabled)).toEqual([false]);
    expect((await project.runtimeResources(first.id)).skills).toEqual([]);
    expect((await shared.listSkills(AGENT_LIBRARY_SCOPE_ID)).map((skill) => skill.enabled)).toEqual([true]);

    files.undo();

    expect((await project.listSkills(first.id)).map((skill) => skill.enabled)).toEqual([true]);

    const second = files.createProject("Second");

    expect((await project.runtimeResources(second.id)).skills.map((skill) => skill.name)).toEqual(["lofi"]);
  });

  it("edits a skill from a project for every project and keeps the project's own switch", async () => {
    const { files, shared, project } = fixture();
    const open = files.createProject("Edits");

    await project.saveSkill(open.id, { name: "trap", description: "Trap moves", body: "Hats.", enabled: false, resources: [] });

    expect((await shared.listSkills(AGENT_LIBRARY_SCOPE_ID)).map((skill) => [skill.name, skill.enabled])).toEqual([["trap", false]]);

    await project.setSkillEnabled(open.id, "trap", true);
    await project.saveSkill(open.id, { previousName: "trap", name: "trap-808", description: "Trap moves", body: "Hats and 808.", enabled: true, resources: [] });

    expect((await project.listSkills(open.id)).map((skill) => [skill.name, skill.enabled])).toEqual([["trap-808", true]]);
    expect((await shared.listSkills(AGENT_LIBRARY_SCOPE_ID)).map((skill) => [skill.name, skill.enabled])).toEqual([["trap-808", false]]);
  });

  it("connects a shared MCP server only where the project keeps it on", async () => {
    const { files, sharedMcp, projectMcp } = fixture();

    const saved = await sharedMcp.save(AGENT_LIBRARY_SCOPE_ID, {
      id: null,
      stableKey: "web",
      displayName: "Web",
      url: "https://mcp.example.com/mcp",
      enabled: true,
      transportPolicy: "streamable-http",
      authMode: "none",
      secretRef: null,
      timeoutMs: 30_000,
      allowedTools: null,
      deniedTools: [],
    });

    expect(saved.saved).toBe(true);

    const open = files.createProject("Servers");

    expect((await projectMcp.runtimeServers(open.id)).map((server) => server.stableKey)).toEqual(["web"]);

    await projectMcp.setEnabled(open.id, "web", false);

    expect(await projectMcp.runtimeServers(open.id)).toEqual([]);
    expect((await sharedMcp.list(AGENT_LIBRARY_SCOPE_ID)).map((server) => server.enabled)).toEqual([true]);
    expect(files.get().agentConfiguration.mcpChoices).toMatchObject([{ name: "web", enabled: false }]);
  });
});
