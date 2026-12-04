import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { AppTitleBar } from "@/Views/Layouts/AppTitleBar";
import type { AppTitleBarProject } from "@/Views/Models/App/Interfaces/AppTitleBarProject";
import { ThemeProvider } from "@/Views/Providers/Theme/theme-provider";

const project: AppTitleBarProject = {
  name: "Open project",
  status: "saved",
  busy: false,
  onUndo: vi.fn(),
  onRedo: vi.fn(),
  onSave: vi.fn(),
  onSaveAs: vi.fn(),
  onClose: vi.fn(),
  recents: [],
  unsaved: [],
  onOpenRecent: vi.fn(),
  onRestore: vi.fn(),
  onMenuOpen: vi.fn(),
  songs: {
    items: [{ id: "s1", name: "Song 1", durationSeconds: 60 }, { id: "s2", name: "Song 2", durationSeconds: 90 }],
    activeId: "s1",
    onActivate: vi.fn(),
    onCreate: vi.fn(),
    onDuplicate: vi.fn(),
    onRename: vi.fn(),
    onRemove: vi.fn(),
    onShowAll: vi.fn(),
  },
};

describe("AppTitleBar", () => {
  it("opens its menus one at a time", async () => {
    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);

    await persistence.init();

    render(
      <ThemeProvider preferences={PreferencesServiceFactory.create(persistence.preferences)} initialMode="system">
        <AppTitleBar bridge={bridge} platform="windows" project={project} onOpenAbout={vi.fn()} onOpenErrorLog={vi.fn()} onOpenProject={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByTestId("song-menu-position")).toHaveTextContent("1/2");

    fireEvent.keyDown(screen.getByTestId("project-menu"), { key: "Enter" });
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(project.onMenuOpen).toHaveBeenCalled();

    fireEvent.keyDown(screen.getByTestId("song-menu"), { key: "Enter" });
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(screen.getByTestId("song-menu")).toHaveAttribute("data-state", "open");
    expect(screen.getByTestId("project-menu")).toHaveAttribute("data-state", "closed");
  });
});
