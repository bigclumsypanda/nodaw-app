import { describe, expect, it } from "vitest";

import { AddProjectFileTool } from "@/Application/Agents/Tools/Files/AddProjectFileTool";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import type { WorkspaceFileUpload } from "@/Application/Projects/Workspace/Interfaces/WorkspaceFileUpload";
import { FakeAssistantFileServices } from "@test/Fakes/FakeAssistantFileServices";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

describe("add_project_file", () => {
  it("takes a data: URI into the project it was called in and refuses links", async () => {
    const projectFiles = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const received: { upload: WorkspaceFileUpload; projectId: string | null }[] = [];

    projectFiles.createProject("Files");

    const tool = AddProjectFileTool.bind({
      projectFiles,
      fileStore: {
        add: (uploads, projectId = null) => {
          received.push(...uploads.map((upload) => ({ upload, projectId })));

          return Promise.resolve({ added: [{ id: "f1", name: uploads[0]?.name ?? "", mediaType: "text/plain", sizeBytes: 2, sha256: "00", addedAt: "" }], rejected: [] });
        },
        addNamed: () => Promise.reject(new Error("not by path here")),
      },
    });

    const context = { contextKey: "mcp", isCurrent: () => true };

    expect(await tool.handle({ name: "notes", data: "data:text/plain;base64,aGk=" }, context)).toMatchObject({ ok: true, data: { file: { id: "f1", name: "notes.txt" } } });
    expect(received[0]).toMatchObject({ upload: { name: "notes.txt", bytes: new TextEncoder().encode("hi") }, projectId: projectFiles.current()?.id });
    expect(await tool.handle({ data: "https://example.com/a.wav" }, context)).toMatchObject({ ok: false });
  });

  it("reads a file NoDAW's computer holds by path, gated and logged like the assistant's other file actions", async () => {
    const projectFiles = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const services = new FakeAssistantFileServices();
    const named: { paths: readonly string[]; projectId: string | null }[] = [];

    projectFiles.createProject("Paths");

    const tool = AddProjectFileTool.bind({
      projectFiles,
      assistantFiles: services,
      fileStore: {
        add: () => Promise.reject(new Error("not inline here")),
        addNamed: (paths, projectId = null) => {
          named.push({ paths, projectId });

          const whoosh = { id: "f2", name: "whoosh.mp3", mediaType: "audio/mpeg", sizeBytes: 11_000, sha256: "11", addedAt: "" };
          const found = paths[0] === "/tmp/sfx/whoosh.mp3";

          return Promise.resolve({ added: found ? [whoosh] : [], rejected: found ? [] : [`${paths[0] ?? ""}: no such file on this computer`] });
        },
      },
    });

    const context = { contextKey: "mcp", isCurrent: () => true };

    expect(await tool.handle({ path: "/tmp/sfx/whoosh.mp3" }, context)).toMatchObject({ ok: true, data: { file: { id: "f2", name: "whoosh.mp3" } } });
    expect(named[0]).toEqual({ paths: ["/tmp/sfx/whoosh.mp3"], projectId: projectFiles.current()?.id });
    expect(services.recorded).toEqual(["Added /tmp/sfx/whoosh.mp3 to the project's files"]);
    expect(await tool.handle({ path: "/tmp/sfx/gone.mp3" }, context)).toEqual({ ok: false, error: "/tmp/sfx/gone.mp3: no such file on this computer" });
    expect(await tool.handle({ path: "/a.mp3", data: "data:text/plain;base64,aGk=" }, context)).toMatchObject({ ok: false });

    services.on = false;
    const off = await tool.handle({ path: "/tmp/sfx/whoosh.mp3" }, context);

    expect(off.ok ? "" : off.error).toContain("Send the file as data instead");
  });
});
