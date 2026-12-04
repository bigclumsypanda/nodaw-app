import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ProjectId } from "@/Domain/Project/Types/ProjectId";
import { DropdownMenu, DropdownMenuContent } from "@/Views/Components/Ui/dropdown-menu";
import { ProjectRecentMenu } from "@/Views/Layouts/ProjectRecentMenu";
import type { AppTitleBarProject } from "@/Views/Models/App/Interfaces/AppTitleBarProject";

function project(overrides: Partial<AppTitleBarProject> = {}): AppTitleBarProject
{
  return {
    name: "Open song",
    status: "saved",
    busy: false,
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onSave: vi.fn(),
    onSaveAs: vi.fn(),
    onClose: vi.fn(),
    recents: [
      {
        documentId: "doc-1",
        filePath: "/songs/ballad.nodaw",
        fileName: "ballad.nodaw",
        title: "Ballad",
        projectId: "p-1",
        isMissing: false,
        openedAt: "2026-10-01T10:00:00Z",
        editedAt: null,
        openCount: 1,
        pinned: false,
      },
      {
        documentId: "doc-2",
        filePath: "/gone/old.nodaw",
        fileName: "old.nodaw",
        title: null,
        projectId: "p-2",
        isMissing: true,
        openedAt: "2026-09-01T10:00:00Z",
        editedAt: null,
        openCount: 1,
        pinned: false,
      },
    ],
    unsaved: [{
      meta: { schema: 1, projectId: "p-3" as unknown as ProjectId, projectName: "Sketch", revision: 4, persistedRevision: 0, snapshotAt: "2026-10-09T20:00:00Z", canonicalPath: null },
      newerThanPersisted: true,
    }],
    onOpenRecent: vi.fn(),
    onRestore: vi.fn(),
    onMenuOpen: vi.fn(),
    songs: {
      items: [{ id: "s1", name: "Song 1", durationSeconds: 60 }],
      activeId: "s1",
      onActivate: vi.fn(),
      onCreate: vi.fn(),
      onDuplicate: vi.fn(),
      onRename: vi.fn(),
      onRemove: vi.fn(),
      onShowAll: vi.fn(),
    },
    ...overrides,
  };
}

function renderMenu(value: AppTitleBarProject): void
{
  render(
    <DropdownMenu open>
      <DropdownMenuContent>
        <ProjectRecentMenu project={value} />
      </DropdownMenuContent>
    </DropdownMenu>,
  );

  fireEvent.keyDown(screen.getByTestId("project-menu-recent"), { key: "ArrowRight" });
}

describe("ProjectRecentMenu", () => {
  it("restores the unsaved work of another project", async () => {
    const value = project();

    renderMenu(value);
    fireEvent.click(await screen.findByTestId("project-menu-unsaved-p-3"));

    expect(value.onRestore).toHaveBeenCalledWith("p-3");
  });

  it("opens a recent file and grays out one that is gone", async () => {
    const value = project();

    renderMenu(value);
    fireEvent.click(await screen.findByTestId("project-menu-recent-doc-1"));

    expect(value.onOpenRecent).toHaveBeenCalledWith(value.recents[0]);
    expect(screen.getByTestId("project-menu-recent-doc-2").getAttribute("data-disabled")).not.toBeNull();
  });
});
