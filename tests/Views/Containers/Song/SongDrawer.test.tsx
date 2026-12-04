import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { SongDrawer, type SongDrawerProps } from "@/Views/Containers/Song/SongDrawer";
import { SONG_DRAWER_COLLAPSED_HEIGHT } from "@/Views/Models/Song/Config/SongDrawerLayoutConfig";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import type { SongSelection } from "@/Views/Models/Song/Types/SongSelection";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";
import { SongScores } from "@test/SongScores";

function seededService(): ProjectFileService
{
  const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

  service.createProject("Drawer");
  service.update(SongScores.with(service, EXAMPLE_SCORE), "seed", "test");

  return service;
}

const CELL_SELECTION: SongSelection = {
  part: { section: "B", occurrence: 1, variant: null },
  parts: [{ section: "B", occurrence: 1, variant: null }],
  track: "lead",
  cell: { track: "lead", section: "B", occurrence: null, variant: null },
  previewVariant: null,
};

const TRACK_SELECTION: SongSelection = { part: null, parts: [], track: "pad", cell: null, previewVariant: null };

const SECTION_SELECTION: SongSelection = {
  part: { section: "A", occurrence: 2, variant: null },
  parts: [{ section: "A", occurrence: 2, variant: null }],
  track: null,
  cell: null,
  previewVariant: null,
};

function drawerProps(overrides: Partial<SongDrawerProps> = {}): SongDrawerProps
{
  return {
    collapsed: false,
    height: 320,
    effectsFocus: new SongEffectsFocus(),
    telemetry: new PlaybackTelemetryStore(),
    plan: null,
    automix: null,
    projectFiles: seededService(),
    score: EXAMPLE_SCORE,
    selection: CELL_SELECTION,
    trackOrder: [],
    onClose: vi.fn(),
    onResize: vi.fn(),
    onToggleCollapsed: vi.fn(),
    ...overrides,
  };
}

describe("SongDrawer", () => {
  it("shows Clip, Sound, Effects, Inspector and Mix tabs and opens the clip for a selected cell", () => {
    render(<SongDrawer {...drawerProps()} />);

    expect(screen.getByTestId("song-drawer")).toBeTruthy();
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Clip", "Sound", "Effects", "Inspector", "Mix"]);
    expect(screen.getByTestId("clip-drawer")).toBeTruthy();
  });

  it("brings the Effects tab forward for a shown chain and the Sound tab for a sound request, opening a collapsed drawer", () => {
    const focus = new SongEffectsFocus();
    const onToggleCollapsed = vi.fn();
    const props = drawerProps({ effectsFocus: focus, selection: TRACK_SELECTION, trackOrder: ["pad", "bass"], collapsed: true, onToggleCollapsed });
    const view = render(<SongDrawer {...props} />);

    act(() => focus.show("pad", 0));
    expect(screen.getByRole("tab", { name: "Effects" })).toHaveAttribute("data-state", "active");
    expect(onToggleCollapsed).toHaveBeenCalledOnce();

    view.rerender(<SongDrawer {...props} collapsed={false} soundRequests={1} />);
    expect(screen.getByRole("tab", { name: "Sound" })).toHaveAttribute("data-state", "active");
  });

  it("lists every chain in the Effects tab and edits the chosen one", () => {
    const focus = new SongEffectsFocus();

    render(<SongDrawer {...drawerProps({ effectsFocus: focus, selection: TRACK_SELECTION, trackOrder: ["drums", "bass", "pad"] })} />);
    act(() => focus.show("bass", 0));

    expect(within(screen.getByTestId("effects-chains")).getAllByRole("button").map((button) => button.getAttribute("data-testid"))).toEqual([
      "effects-chain-drums",
      "effects-chain-bass",
      "effects-chain-pad",
      "effects-chain-master",
      "effects-chain-bus:music",
      "effects-chain-bus:drums",
      "effects-chain-bus:fx",
      "effects-chain-bus:room",
    ]);

    expect(screen.getByTestId("mix-fx-panel-bass")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("effects-chain-master"));
    expect(screen.getByTestId("mix-fx-panel-master")).toBeInTheDocument();
  });

  it("stays open without a Close button and shows the mixer when nothing is selected", () => {
    const view = render(<SongDrawer {...drawerProps()} />);

    const clip = screen.getByTestId("clip-drawer");

    expect(screen.queryByTestId("song-drawer-close")).toBeNull();
    expect(within(clip).queryByRole("button", { name: "Close" })).toBeNull();
    expect(within(clip).queryByText("lead@B")).toBeNull();

    view.unmount();
    render(<SongDrawer {...drawerProps({ selection: { cell: null, track: null, part: null, parts: [], previewVariant: null } })} />);
    expect(screen.getByTestId("mix-drawer")).toBeTruthy();
  });

  it("applies the workspace height and collapses to the header", () => {
    const props = drawerProps();
    const view = render(<SongDrawer {...props} />);

    expect(screen.getByTestId("song-drawer").style.height).toBe("320px");

    fireEvent.click(screen.getByTestId("song-drawer-collapse"));
    expect(props.onToggleCollapsed).toHaveBeenCalledTimes(1);

    view.rerender(<SongDrawer {...props} collapsed />);

    expect(screen.getByTestId("song-drawer").style.height).toBe(`${SONG_DRAWER_COLLAPSED_HEIGHT}px`);
    expect(screen.queryByTestId("song-drawer-handle")).toBeNull();
  });

  it("resizes from the drag handle and with arrow keys", () => {
    const onResize = vi.fn();

    render(<SongDrawer {...drawerProps({ height: 320, onResize })} />);

    const handle = screen.getByTestId("song-drawer-handle");

    fireEvent.pointerDown(handle, { clientY: 500, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientY: 420, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(400);

    fireEvent.pointerUp(handle, { clientY: 420, pointerId: 1 });
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    expect(onResize).toHaveBeenLastCalledWith(344);
  });

  it("remembers and reopens the last drawer tab", () => {
    const onTabChange = vi.fn();
    const props = drawerProps({ initialTab: "sound", onTabChange });
    const first = render(<SongDrawer {...props} />);

    expect(screen.getByTestId("sound-drawer")).toBeTruthy();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Inspector" }), { button: 0 });
    expect(onTabChange).toHaveBeenCalledWith("inspector");
    first.unmount();

    render(<SongDrawer {...props} initialTab="inspector" />);
    expect(screen.getByTestId("inspector-panel")).toBeTruthy();
  });

  it("applies a remembered tab that arrives after mount once", () => {
    const props = drawerProps({ initialTab: null });
    const view = render(<SongDrawer {...props} />);

    expect(screen.getByTestId("clip-drawer")).toBeTruthy();

    view.rerender(<SongDrawer {...props} initialTab="mix" />);
    expect(screen.getByTestId("mix-drawer")).toBeTruthy();
  });

  it("ignores a remembered tab the selection cannot show", () => {
    render(<SongDrawer {...drawerProps({ initialTab: "sound", selection: SECTION_SELECTION })} />);

    expect(screen.getByTestId("inspector-panel")).toBeTruthy();
    expect(screen.getByTestId("inspector-part").textContent).toBe("A#2");
  });

  it("renders no raw translation placeholders in any drawer tab", () => {
    render(<SongDrawer {...drawerProps({ trackOrder: ["lead"] })} />);

    const drawer = screen.getByTestId("song-drawer");

    for (const tab of ["Clip", "Sound", "Mix", "Inspector"]) {
      fireEvent.mouseDown(screen.getByRole("tab", { name: tab }), { button: 0 });
      expect(drawer.textContent ?? "").not.toContain("{{");
    }
  });

  it("switches from the clip to the sound drawer, the mix strips and the inspector", () => {
    render(<SongDrawer {...drawerProps({ trackOrder: ["lead"] })} />);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Sound" }), { button: 0 });

    expect(screen.getByTestId("sound-drawer")).toBeTruthy();
    expect(screen.getByTestId("sound-drawer-current").getAttribute("title")).toBe("sfz/vcsl/flute");

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mix" }), { button: 0 });

    expect(screen.getByTestId("mix-drawer")).toBeTruthy();
    expect(screen.getByTestId("mix-strip-lead")).toBeTruthy();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Inspector" }), { button: 0 });

    expect(screen.getByTestId("inspector-panel")).toBeTruthy();
    expect(screen.getByTestId("inspector-track").textContent).toBe("lead");
  });

  it("opens on the inspector for a section-only selection", () => {
    render(<SongDrawer {...drawerProps({ selection: SECTION_SELECTION })} />);

    expect(screen.getByTestId("inspector-panel")).toBeTruthy();
    expect(screen.getByTestId("inspector-part").textContent).toBe("A#2");
    expect(screen.getByRole("tab", { name: "Clip" }).getAttribute("data-disabled")).toBeNull();

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Clip" }), { button: 0 });
    expect(screen.getByTestId("song-drawer-no-clip")).toBeTruthy();
  });
});
