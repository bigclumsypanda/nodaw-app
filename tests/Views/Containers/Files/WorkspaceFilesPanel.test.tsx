// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { WorkspaceFileService } from "@/Application/Projects/Workspace/Models/WorkspaceFileService";
import { WorkspaceFilesPanel } from "@/Views/Containers/Files/WorkspaceFilesPanel";
import { I18nInitializer } from "@/Views/Translations";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { renderWithNotifications } from "@test/render-with-notifications";

function Harness({ files, service }: { readonly files: ProjectFileService; readonly service: WorkspaceFileService })
{
  const project = useSyncExternalStore((listener) => files.subscribe(listener), () => files.get());

  return <WorkspaceFilesPanel files={project.files} read={() => Promise.reject(new Error("no preview"))} service={service} onMention={vi.fn()} onUndo={() => files.undo()} />;
}

function setup(): { readonly files: ProjectFileService; readonly service: WorkspaceFileService }
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  let next = 0;

  files.createProject("Files");

  const service = new WorkspaceFileService(files, {
    pickWorkspaceFiles: () => Promise.resolve(null),
    importDroppedWorkspaceFiles: () => Promise.resolve({ files: [], rejected: [] }),
    importNamedWorkspaceFiles: () => Promise.resolve({ files: [], rejected: [] }),
    importWorkspaceFile: (name, bytes) => {
      next += 1;

      if (name.endsWith(".exe")) {
        return Promise.reject(new Error(`${name}: this file type is not supported`));
      }

      return Promise.resolve({ name, mediaType: "text/markdown", size: bytes.length, sha256: String(next).padStart(64, "0") });
    },
    readWorkspaceFile: () => Promise.reject(new Error("missing")),
    exportWorkspaceFile: () => Promise.resolve(false),
    pickCoverPicture: () => Promise.resolve(null),
    coverThumbnail: () => Promise.reject(new Error("no covers here")),
  });

  renderWithNotifications(<Harness files={files} service={service} />);

  return { files, service };
}

function dropped(names: readonly string[]): { readonly dataTransfer: { readonly types: readonly string[]; readonly files: readonly File[] } }
{
  const list = names.map((name) => {
    const file = new File(["# notes"], name, { type: "text/markdown" });

    Object.defineProperty(file, "arrayBuffer", { value: () => Promise.resolve(new TextEncoder().encode("# notes").buffer) });

    return file;
  });

  return { dataTransfer: { types: ["Files"], files: list } };
}

describe("WorkspaceFilesPanel", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("takes dropped files into the project as one Undo step and says which ones it refused", async () => {
    const { files } = setup();

    expect(screen.getByTestId("workspace-files-empty")).toBeInTheDocument();

    fireEvent.drop(screen.getByTestId("workspace-files"), dropped(["brief.md", "notes.md", "tool.exe"]));

    await waitFor(() => expect(screen.getByTestId("workspace-file-f2")).toBeInTheDocument());
    expect(files.get().files.map((file) => file.name)).toEqual(["brief.md", "notes.md"]);
    expect(await screen.findByText(/Not added — tool\.exe: this file type is not supported/u)).toBeInTheDocument();

    act(() => files.undo());
    expect(files.get().files).toEqual([]);
  });

  it("deletes the selected file with the keyboard at once and offers Undo", async () => {
    const { files } = setup();

    fireEvent.drop(screen.getByTestId("workspace-files"), dropped(["brief.md"]));
    fireEvent.click(await screen.findByTestId("workspace-file-f1"));
    fireEvent.keyDown(screen.getByTestId("workspace-files-grid"), { key: "Delete" });

    expect(files.get().files).toEqual([]);

    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(files.get().files.map((file) => file.name)).toEqual(["brief.md"]);
  });

  it("renames only the name, keeping the extension beside the field", async () => {
    const { files } = setup();

    fireEvent.drop(screen.getByTestId("workspace-files"), dropped(["brief.md"]));
    fireEvent.click(await screen.findByTestId("workspace-file-f1"));
    fireEvent.keyDown(screen.getByTestId("workspace-files-grid"), { key: "F2" });

    const field = await screen.findByTestId("workspace-file-name-input");

    expect(field).toHaveValue("brief");
    expect(screen.getByText(".md")).toBeInTheDocument();

    fireEvent.change(field, { target: { value: "song brief" } });
    fireEvent.click(screen.getByTestId("workspace-file-rename-save"));

    expect(files.get().files.map((file) => file.name)).toEqual(["song brief.md"]);
  });
});
