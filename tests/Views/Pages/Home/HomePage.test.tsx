// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RecentDocumentRecord } from "@/Application/Persistence/Interfaces/RecentDocumentRecord";
import type { HomePageProps } from "@/Views/Models/Home/Interfaces/HomePageProps";
import { HomePage } from "@/Views/Pages/Home/HomePage";
import { I18nInitializer } from "@/Views/Translations";

const RECENT: RecentDocumentRecord = {
  documentId: "home-page-recent-1",
  filePath: "/music/Night drive.nodaw",
  fileName: "Night drive.nodaw",
  title: "Night drive",
  projectId: null,
  isMissing: false,
  openedAt: "2026-10-01T10:00:00.000Z",
  editedAt: null,
  openCount: 1,
  pinned: false,
};

function renderHome(overrides: Partial<HomePageProps> = {}): HomePageProps
{
  const props: HomePageProps = {
    recents: [],
    summaries: new Map(),
    recovery: [],
    busy: false,
    overview: { model: null, modelReady: true, skills: 2, mcpServers: 0, serverPort: null, packs: 12, plugins: 3 },
    onNavigate: vi.fn(),
    onCreate: vi.fn(),
    onOpenPicker: vi.fn(),
    onOpenRecent: vi.fn(),
    onRemoveRecent: vi.fn(),
    onRestoreRecovery: vi.fn(),
    onDiscardRecovery: vi.fn(),
    ...overrides,
  };

  render(<HomePage {...props} />);

  return props;
}

describe("HomePage", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("creates a project with the trimmed name on submit", () => {
    const props = renderHome();

    fireEvent.change(screen.getByRole("textbox", { name: "Project name" }), { target: { value: "  Night drive  " } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(props.onCreate).toHaveBeenCalledWith("Night drive");
  });

  it("shows the studio at a glance and opens a tile's page", () => {
    const props = renderHome();

    expect(screen.getByTestId("home-studio-model").textContent).toContain("Not set up");
    expect(screen.getByTestId("home-studio-skills").textContent).toContain("2");
    expect(screen.getByTestId("home-studio-server").textContent).toContain("Off");

    fireEvent.click(screen.getByTestId("home-studio-mcpServers"));
    fireEvent.click(screen.getByTestId("home-studio-model"));

    expect(props.onNavigate).toHaveBeenNthCalledWith(1, "library");
    expect(props.onNavigate).toHaveBeenNthCalledWith(2, "providers");
  });

  it("explains an empty recents list", () => {
    renderHome();

    expect(screen.getByText("No recent projects yet")).toBeInTheDocument();
  });

  it("opens and removes a recent project", () => {
    const props = renderHome({ recents: [RECENT] });

    fireEvent.click(screen.getByRole("button", { name: "Night drive" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Night drive from recent projects" }));

    expect(props.onOpenRecent).toHaveBeenCalledWith(RECENT);
    expect(props.onRemoveRecent).toHaveBeenCalledWith(RECENT);
    expect(screen.getByText("/music/Night drive.nodaw")).toBeInTheDocument();
    expect(screen.getByRole("status", { name: "Reading project…" })).toBeInTheDocument();
  });

  it("shows a one-song project's form, facts and tracks, or explains an unreachable file", () => {
    const song = {
      id: "s1",
      name: "Song 1",
      tempo: 118,
      key: "A aeolian",
      meter: "4/4",
      durationSeconds: 65,
      bars: 32,
      form: [{ section: "intro", bars: 4 }, { section: "A", bars: 8 }],
      sectionCount: 2,
      trackCount: 3,
      layerCount: 0,
      clipCount: 4,
      macroCount: 2,
      variantCount: 0,
      roles: [{ role: "keys", count: 2 }, { role: "bass", count: 1 }],
      tracks: [{ name: "piano", role: "keys", sound: "piano/grand" }, { name: "rhodes", role: "keys", sound: "piano/grand" }, { name: "bass", role: "bass", sound: "bass/finger" }],
      profile: null,
      target: null,
      createdAt: "2026-10-01T10:00:00Z",
      updatedAt: "2026-10-01T10:00:00Z",
    };

    const summary = { name: "Night drive", songs: [song], soundCount: 0 };

    const other = { ...RECENT, documentId: "home-page-recent-2", title: "Lost demo", filePath: "/music/Lost demo.nodaw" };

    renderHome({
      recents: [RECENT, other],
      summaries: new Map([
        [RECENT.documentId, { status: "ready" as const, summary }],
        [other.documentId, { status: "unavailable" as const }],
      ]),
    });

    expect(screen.getByTestId("song-shape")).toHaveTextContent("introA");
    expect(screen.getByText("118 BPM")).toBeInTheDocument();
    expect(screen.getByText("≈ 1:05")).toBeInTheDocument();
    expect(screen.getByText("3 tracks")).toBeInTheDocument();
    expect(screen.getByTestId("recent-instruments")).toHaveTextContent("Grand piano×2");
    expect(screen.getByTestId("recent-instruments")).toHaveTextContent("Bass guitar");
    expect(screen.getByText("File not reachable — moved, renamed or deleted?")).toBeInTheDocument();
  });

  it("lists the songs of a project that holds several, with the tracks of all of them", () => {
    const song = (id: string, name: string, tracks: number) => ({
      id,
      name,
      tempo: 100,
      key: "C major",
      meter: "4/4",
      durationSeconds: 90,
      bars: 16,
      form: [{ section: "A", bars: 16 }],
      sectionCount: 1,
      trackCount: tracks,
      layerCount: 0,
      clipCount: 0,
      macroCount: 0,
      variantCount: 0,
      roles: [{ role: "pad", count: tracks }],
      tracks: [],
      profile: null,
      target: null,
      createdAt: "2026-10-01T10:00:00Z",
      updatedAt: "2026-10-01T10:00:00Z",
    });

    const summary = { name: "Night drive", songs: [song("s1", "Menu", 2), song("s2", "Battle", 3), song("s3", "Boss", 1), song("s4", "Victory", 1)], soundCount: 0 };

    renderHome({ recents: [RECENT], summaries: new Map([[RECENT.documentId, { status: "ready" as const, summary }]]) });

    expect(screen.getByTestId("recent-songs")).toHaveTextContent("Menu");
    expect(screen.getByTestId("recent-songs")).toHaveTextContent("Boss");
    expect(screen.getByText("+1 more song")).toBeInTheDocument();
    expect(screen.getByText("4 songs · 7 tracks")).toBeInTheDocument();
  });
});
