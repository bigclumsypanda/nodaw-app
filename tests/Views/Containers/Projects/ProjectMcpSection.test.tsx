// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { McpServerView } from "@/Application/Mcp/Interfaces/McpServerView";
import type { ProjectMcpService } from "@/Application/Mcp/Interfaces/ProjectMcpService";
import type { RemoteMcpSnapshot } from "@/Application/Mcp/Interfaces/RemoteMcpSnapshot";
import { ProjectMcpSection } from "@/Views/Containers/Projects/ProjectMcpSection";
import { I18nInitializer } from "@/Views/Translations";

const VIEW: McpServerView = {
  id: "server-1",
  projectId: "project-1",
  stableKey: "taskboard",
  displayName: "TaskBoard",
  url: "https://mcp.example.com",
  enabled: true,
  transportPolicy: "streamable-http",
  authMode: "none",
  secretRef: null,
  secretConfigured: false,
  timeoutMs: 5_000,
  allowedTools: null,
  deniedTools: [],
  createdAt: "2026-09-15T00:00:00.000Z",
  updatedAt: "2026-09-15T00:00:00.000Z",
};

const RUNTIME: RemoteMcpSnapshot = {
  projectId: "project-1",
  servers: [{
    serverId: "server-1",
    displayName: "TaskBoard",
    status: "connected",
    serverName: "taskboard",
    serverVersion: "2.1.0",
    protocolVersion: "2025-11-25",
    registeredToolCount: 3,
    message: null,
  }],
  issues: [{
    code: "tool-denied",
    serverId: "server-1",
    serverDisplayName: "TaskBoard",
    toolName: "delete_all",
    detail: "denied",
  }],
};

function service(): ProjectMcpService
{
  const resolved = (): Promise<void> => Promise.resolve();

  return {
    list: () => Promise.resolve([VIEW]),
    save: () => Promise.resolve({ saved: false, view: null, issues: [] }),
    remove: resolved,
    setEnabled: resolved,
    testConnection: () =>
      Promise.resolve({
        ok: false,
        serverName: null,
        serverVersion: null,
        protocolVersion: null,
        toolCount: 0,
        registeredToolCount: 0,
        issues: [],
        message: null,
      }),
    saveSecret: resolved,
    removeSecret: resolved,
    runtimeServers: () => Promise.resolve([]),
  };
}

describe("ProjectMcpSection live status", () => {
  it("renders the live connection state and rejected tools", async () => {
    I18nInitializer.setup("en");

    render(
      <ProjectMcpSection
        scope="project"
        projectId="project-1"
        service={service()}
        runtime={RUNTIME}
        onNotice={() => undefined}
        onError={() => undefined}
      />,
    );

    const live = await screen.findByTestId("mcp-live-server-1");

    expect(live.textContent).toContain("Connected");
    expect(live.textContent).toContain("taskboard 2.1.0");
    expect(screen.getByText("Rejected tools")).toBeInTheDocument();
    expect(screen.getByText(/delete_all/)).toBeInTheDocument();
  });
});
