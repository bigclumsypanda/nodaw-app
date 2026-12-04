import { describe, expect, it } from "vitest";

import { AgentLibrary } from "@/Application/AgentLibrary/Models/AgentLibrary";

import type { McpServerDraft } from "@/Application/Mcp/Interfaces/McpServerDraft";
import { ProjectMcpService } from "@/Application/Mcp/Models/ProjectMcpService";
import { ProjectAgentResourcesServiceFactory } from "@/Application/Projects/AgentResources/ProjectAgentResourcesServiceFactory";
import type { ProjectFileAccessor } from "@/Application/Projects/ProjectFiles/Interfaces/ProjectFileAccessor";
import type { ProjectFile } from "@/Domain/Project/Interfaces/ProjectFile";
import { ProjectFileFactory } from "@/Domain/Project/Models/ProjectFileFactory";

import { FakeMcpClientFactory } from "@test/Fakes/FakeMcpClientFactory";
import { FakeMcpSecretStore } from "@test/Fakes/FakeMcpSecretStore";
import { InMemoryAgentLibraryStore } from "@test/Fakes/InMemoryAgentLibraryStore";

function draft(overrides: Partial<McpServerDraft> = {}): McpServerDraft
{
  return {
    id: null,
    stableKey: "taskboard",
    displayName: "TaskBoard",
    url: "https://mcp.example.com",
    enabled: true,
    transportPolicy: "streamable-http",
    authMode: "none",
    secretRef: null,
    timeoutMs: 5_000,
    allowedTools: null,
    deniedTools: [],
    ...overrides,
  };
}

function fixture()
{
  let project: ProjectFile = ProjectFileFactory.create({ name: "Icons" });

  const accessor: ProjectFileAccessor = {
    get: () => project,
    update: (next) => {
      project = next;
    },
  };

  const projectId = project.id;

  return { accessor, projectId };
}

function serviceFor(accessor: ProjectFileAccessor, clientFactory = new FakeMcpClientFactory([]), library = new AgentLibrary(new InMemoryAgentLibraryStore()))
{
  return new ProjectMcpService({
    repository: ProjectAgentResourcesServiceFactory.mcpRepository(accessor, library),
    secretStore: new FakeMcpSecretStore(),
    clientFactory,
  });
}

describe("ProjectMcpService", () => {
  it("saves and lists a remote server without exposing a secret", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    const result = await service.save(projectId, draft());
    const views = await service.list(projectId);

    expect(result.saved).toBe(true);
    expect(views).toHaveLength(1);
    expect(views[0]).toMatchObject({ stableKey: "taskboard", enabled: true, secretConfigured: false });
  });

  it("updates an existing server in place", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    await service.save(projectId, draft());
    const saved = (await service.list(projectId))[0]!;
    const rename = await service.save(projectId, draft({ id: saved.id, displayName: "Renamed" }));
    const views = await service.list(projectId);

    expect(rename.saved).toBe(true);
    expect(views).toHaveLength(1);
    expect(views[0]?.displayName).toBe("Renamed");
  });

  it("rejects a server key that another server already uses", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    await service.save(projectId, draft({ stableKey: "alpha" }));
    await service.save(projectId, draft({ stableKey: "beta" }));
    const beta = (await service.list(projectId)).find((view) => view.stableKey === "beta")!;
    const result = await service.save(projectId, draft({ id: beta.id, stableKey: "alpha" }));

    expect(result.saved).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(["key-duplicate"]);
  });

  it("rejects an insecure remote HTTP url", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    const result = await service.save(projectId, draft({ url: "http://mcp.example.com" }));

    expect(result.saved).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toEqual(["url-insecure"]);
  });

  it("rejects a url that embeds credentials", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    const result = await service.save(projectId, draft({ url: "https://user:pass@mcp.example.com" }));

    expect(result.issues.map((issue) => issue.code)).toEqual(["url-credentials"]);
  });

  it("requires a credential reference for OAuth servers", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    const missing = await service.save(projectId, draft({ authMode: "oauth", secretRef: null }));
    const saved = await service.save(projectId, draft({ authMode: "oauth", secretRef: "taskboard-oauth" }));

    expect(missing.saved).toBe(false);
    expect(missing.issues.map((issue) => issue.code)).toEqual(["secret-ref-invalid"]);
    expect(saved.saved).toBe(true);
    expect((await service.list(projectId))[0]?.authMode).toBe("oauth");
  });

  it("only returns enabled servers as runtime configuration", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    await service.save(projectId, draft({ stableKey: "enabled" }));
    await service.save(projectId, draft({ stableKey: "disabled", enabled: false }));

    const servers = await service.runtimeServers(projectId);

    expect(servers.map((server) => server.stableKey)).toEqual(["enabled"]);
  });

  it("tests a connection and reports registered tool counts", async () => {
    const { accessor, projectId } = fixture();

    const clientFactory = new FakeMcpClientFactory([
      { name: "list_tasks", description: "List tasks", inputSchema: { type: "object" }, readOnly: null },
      { name: "broken", description: "Broken", inputSchema: { type: "object", properties: { x: { $ref: "#/y" } } }, readOnly: null },
    ]);

    const service = serviceFor(accessor, clientFactory);

    await service.save(projectId, draft());
    const result = await service.testConnection(projectId, "taskboard");

    expect(result.ok).toBe(true);
    expect(result.serverName).toBe("fake");
    expect(result.toolCount).toBe(2);
    expect(result.registeredToolCount).toBe(1);
    expect(result.issues.map((issue) => issue.code)).toEqual(["schema-unsupported"]);
  });

  it("reports an auth failure when a bearer secret is not configured", async () => {
    const { accessor, projectId } = fixture();
    const service = serviceFor(accessor);

    await service.save(projectId, draft({ authMode: "bearer", secretRef: "taskboard-token" }));
    const result = await service.testConnection(projectId, "taskboard");

    expect(result.ok).toBe(false);
    expect(result.message).toBe("auth-failed");
  });

  it("marks a bearer secret as configured after it is written", async () => {
    const { accessor, projectId } = fixture();
    const secrets = new FakeMcpSecretStore();

    const service = new ProjectMcpService({
      repository: ProjectAgentResourcesServiceFactory.mcpRepository(accessor, new AgentLibrary(new InMemoryAgentLibraryStore())),
      secretStore: secrets,
      clientFactory: new FakeMcpClientFactory([]),
    });

    await service.save(projectId, draft({ authMode: "bearer", secretRef: "taskboard-token" }));
    await service.saveSecret("taskboard-token", "sk-live-123");
    const views = await service.list(projectId);

    expect(views[0]?.secretConfigured).toBe(true);
    expect(secrets.values.get("taskboard-token")).toBe("sk-live-123");
  });
});
