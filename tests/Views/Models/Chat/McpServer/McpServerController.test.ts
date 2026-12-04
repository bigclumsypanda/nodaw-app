import { describe, expect, it, vi } from "vitest";

import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { McpServerController } from "@/Views/Models/Chat/McpServer/McpServerController";
import { McpServerToolSetProvider } from "@/Views/Models/Chat/McpServer/McpServerToolSetProvider";

import { memoryPreferenceRepository } from "@test/Fakes/FakeMcpServerController";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

describe("McpServerController", () => {
  it("opens on the view the user left it on", async () => {
    const repository = memoryPreferenceRepository();

    const controller = (): McpServerController =>
      new McpServerController({
        host: new MockNativeBridge(),
        preferences: PreferencesServiceFactory.create(repository),
        toolSets: new McpServerToolSetProvider({ getProject: () => null, projectFiles: new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort()) }),
      });

    const first = controller();

    await first.initialize();
    first.setModeActive(true);
    first.dispose();
    await vi.waitFor(async () => expect((await PreferencesServiceFactory.create(repository).getAssistantPanel()).mcpMode).toBe(true));

    const restarted = controller();

    await restarted.initialize();

    expect(restarted.snapshot().modeActive).toBe(true);
    restarted.dispose();
  });

  it("tells a running server when the file actions were switched off, without a restart", async () => {
    const host = new MockNativeBridge();
    let fileActions = true;

    const controller = new McpServerController({
      host,
      preferences: PreferencesServiceFactory.create(memoryPreferenceRepository()),
      toolSets: new McpServerToolSetProvider({ getProject: () => null, projectFiles: new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort()) }),
      fileActionsEnabled: () => Promise.resolve(fileActions),
    });

    await controller.initialize();
    await controller.start();

    expect(host.mcpServerInstructions).not.toContain("file actions off");

    fileActions = false;
    host.emitMcpServerRequest({ kind: "listTools", requestId: "mcp-1" });

    await vi.waitFor(() => expect(host.mcpServerInstructions).toContain("file actions off"));
    expect(host.calls.filter((call) => call === "startMcpServer")).toHaveLength(1);
    controller.dispose();
  });
});
