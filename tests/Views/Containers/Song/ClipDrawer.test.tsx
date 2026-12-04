import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { ContentCatalog } from "@/Application/Content/Models/ContentCatalog";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ClipDrawer } from "@/Views/Containers/Song/ClipDrawer";
import type { ClipSelection } from "@/Views/Models/Song/Types/ClipSelection";
import { ContentContext } from "@/Views/Providers/Content/content-context";
import type { ContentLibrary } from "@/Views/Providers/Content/Interfaces/ContentLibrary";
import { contentPackFixture } from "@test/Fakes/ContentPackFixture";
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

function Harness(
  { service, selection, onPreviewNote }: { readonly service: ProjectFileService; readonly selection: ClipSelection; readonly onPreviewNote?: (track: string, pitch: number, velocity: number) => void },
)
{
  const [score, setScore] = useState(service.activeSong().score);

  useEffect(() => service.subscribe(() => setScore(service.activeSong().score)), [service]);

  return <ClipDrawer onClose={() => undefined} projectFiles={service} score={score} selection={selection} {...(onPreviewNote === undefined ? {} : { onPreviewNote })} />;
}

function mockGridRect(grid: HTMLElement): void
{
  vi.spyOn(grid, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 960, bottom: 120, width: 960, height: 120, toJSON: () => ({}) });
}

describe("ClipDrawer", () => {
  it("opens for a selected cell with the views its clip has: the step grid only for drums, no clip text", () => {
    const service = seededService();
    const { rerender } = render(<Harness selection={{ track: "lead", section: "B", occurrence: null, variant: null }} service={service} />);

    expect(screen.getByTestId("clip-drawer")).toBeTruthy();
    expect(screen.getByText("lead@B")).toBeTruthy();
    expect(screen.getByTestId("clip-piano-grid")).toBeTruthy();
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByTestId("clip-play-panel")).toBeTruthy();

    rerender(<Harness selection={{ track: "drums", section: "A", occurrence: null, variant: null }} service={service} />);

    expect(screen.getByRole("tab", { name: "Drum grid" }).getAttribute("data-state")).toBe("active");
  });

  it("names the key above the keyboard and zooms the rows and the time from its corner", () => {
    render(<Harness selection={{ track: "lead", section: "B", occurrence: null, variant: null }} service={seededService()} />);

    expect(screen.getByTestId("clip-key").textContent).toBe("D dorian");
    expect(screen.getByTestId("clip-scale-row-62").style.height).toBe("16px");

    fireEvent.click(screen.getByRole("button", { name: "Taller rows" }));

    expect(screen.getByTestId("clip-scale-row-62").style.height).toBe("20px");
    expect(screen.getByRole("button", { name: "Fit the clip to the width" })).toBeDisabled();
  });

  it("renders the scale rows, chord lane and velocity lane of the selected section", () => {
    render(<Harness selection={{ track: "lead", section: "B", occurrence: null, variant: null }} service={seededService()} />);

    expect(screen.getByTestId("clip-scale-row-62").getAttribute("data-tonic")).toBe("true");
    expect(screen.getByTestId("clip-scale-row-62").getAttribute("data-in-scale")).toBe("true");
    expect(screen.getByTestId("clip-scale-row-63").getAttribute("data-in-scale")).toBe("false");

    expect(screen.getAllByTestId(/^clip-chord-bar-/).length).toBe(8);
    expect(screen.getByTestId("clip-chord-bar-0").textContent).toContain("bIII");
    expect(screen.getByTestId("clip-chord-bar-4").textContent).toContain("bIII");

    const velocity = screen.getByTestId("clip-velocity-lane");

    expect(velocity.querySelectorAll("div[data-testid^='clip-velocity-']").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId(/^clip-note-/).length).toBeGreaterThan(0);
  });

  it("freezes a generated clip on the first note edit and Undo restores the generator", () => {
    const service = seededService();
    const before = service.activeSong().score;

    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={service} />);

    mockGridRect(screen.getByTestId("clip-piano-grid"));
    fireEvent.click(screen.getByTestId("clip-piano-grid"), { clientX: 120, clientY: 24 });

    expect(screen.getByTestId("clip-drawer-notice").textContent).toContain("Converted");
    expect(service.activeSong().score).toContain("pad A notes");
    expect(service.activeSong().score).toContain("performed");
    expect(service.activeSong().score).toContain('from="chord seed=7 gen=1"');
    expect(service.activeSong().score).not.toContain("pad A chord");

    act(() => service.undo());

    expect(service.activeSong().score).toBe(before);
    expect(screen.queryByTestId("clip-drawer-notice")).toBeNull();
  });

  it("keeps later note edits explicit and does not freeze again", () => {
    const service = seededService();

    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={service} />);

    mockGridRect(screen.getByTestId("clip-piano-grid"));
    fireEvent.click(screen.getByTestId("clip-piano-grid"), { clientX: 120, clientY: 24 });

    const gridAgain = screen.getByTestId("clip-piano-grid");

    mockGridRect(gridAgain);
    fireEvent.click(gridAgain, { clientX: 240, clientY: 24 });

    expect(service.activeSong().score.match(/pad A notes/gu)?.length).toBe(1);
    expect(service.activeSong().score).toContain("performed");
    expect(service.activeSong().score).toContain('from="chord seed=7 gen=1"');
  });

  it("shows the phrasing lanes of a chord clip: harmonic pedalling and the expression curve", () => {
    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={seededService()} />);

    const lanes = screen.getAllByTestId("clip-cc-lane").map((lane) => lane.textContent ?? "");

    expect(lanes.some((lane) => lane.includes("Sustain"))).toBe(true);
    expect(lanes.some((lane) => lane.includes("Expression"))).toBe(true);
  });

  it("edits the drum pattern from the step grid and Undo restores it", () => {
    const service = seededService();
    const before = service.activeSong().score;

    render(<Harness selection={{ track: "drums", section: "A", occurrence: null, variant: null }} service={service} />);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Drum grid" }), { button: 0 });
    fireEvent.click(screen.getByTestId("clip-drum-cell-k-1"));

    expect(service.activeSong().score).toContain('"k k . . s . . k . . k . s . . ."');
    fireEvent.click(screen.getByTestId("clip-drum-cell-k-1"));
    expect(service.activeSong().score).toContain('"k k! . . s . . k . . k . s . . ."');

    act(() => service.undo());
    act(() => service.undo());
    expect(service.activeSong().score).toBe(before);
  });

  it("plays the hit a step adds and the drum a lane's name names, on the track's kit", () => {
    const onPreviewNote = vi.fn();

    render(<Harness onPreviewNote={onPreviewNote} selection={{ track: "drums", section: "A", occurrence: null, variant: null }} service={seededService()} />);

    fireEvent.mouseDown(screen.getByRole("tab", { name: "Drum grid" }), { button: 0 });
    fireEvent.click(screen.getByTestId("clip-drum-cell-k-1"));
    fireEvent.click(screen.getByTestId("clip-drum-cell-k-1"));
    fireEvent.click(screen.getByTestId("clip-drum-cell-k-1"));
    fireEvent.click(screen.getByTestId("clip-drum-lane-s"));

    expect(onPreviewNote.mock.calls).toEqual([["drums", 36, 96], ["drums", 36, 124], ["drums", 38, 96]]);
  });

  it("freezes a generated clip into performed notes on its first piano-roll edit", () => {
    const service = seededService();

    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={service} />);

    mockGridRect(screen.getByTestId("clip-piano-grid"));
    fireEvent.click(screen.getByTestId("clip-piano-grid"), { clientX: 120, clientY: 24 });

    expect(service.activeSong().score).toMatch(/pad A notes .*performed/u);
  });

  it("switches the clip's and one note's recorded articulation on a sound that has them", async () => {
    const catalog = new ContentCatalog([contentPackFixture({
      id: "drawer-strings",
      instruments: [{
        id: "drawer-strings/violins",
        name: "Violins",
        path: "violins-sustain.sfz",
        roles: ["pad"],
        tags: ["strings"],
        description: "Violins.",
        gainDb: 0,
        articulations: { sustain: { path: "violins-sustain.sfz" }, pizzicato: { path: "violins-pizzicato.sfz" } },
        defaultArticulation: "sustain",
      }],
    })]);

    const library = { catalog } as unknown as ContentLibrary;
    const service = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
    const selection = { track: "v", section: "A", occurrence: null, variant: null };

    service.createProject("Articulations");

    service.update(
      SongScores.with(service, 'song tempo=120 key=C:major meter=4/4 seed=1 gen=1\nform A:1\ntrack v sound=sfz/drawer-strings/violins role=pad\nv A notes "C4:1/2 D4:1/2"\n'),
      "seed",
      "test",
    );

    render(
      <ContentContext.Provider value={library}>
        <Harness selection={selection} service={service} />
      </ContentContext.Provider>,
    );

    fireEvent.click(within(screen.getByTestId("clip-articulation")).getByRole("radio", { name: "pizzicato" }));

    expect(service.activeSong().score).toContain('v A notes articulation=pizzicato "');

    fireEvent.click(within(screen.getByTestId("clip-articulation")).getByRole("radio", { name: "Track default (sustain)" }));

    expect(service.activeSong().score).not.toContain("articulation=");

    const note = screen.getAllByTestId(/^clip-note-e/)[0];

    fireEvent.contextMenu(note as HTMLElement);
    fireEvent.click(await screen.findByRole("menuitemradio", { name: "pizzicato" }));

    expect(service.activeSong().score).toMatch(/v A notes "C4@0:1\/2:v\d+:pizzicato D4/u);
  });

  it("edits the idiom of a chord clip: its style parameters write one undoable clip edit", () => {
    const service = seededService();

    service.update(SongScores.with(service, service.activeSong().score.replace(`pad A chord voicing=spread`, `pad A chord style=strum voicing=spread`)), "seed", "test");
    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={service} />);

    expect(screen.getByTestId("clip-style")).toBeTruthy();
    expect(screen.getByTestId("clip-param-tuning")).toBeTruthy();

    act(() => {
      fireEvent.keyDown(screen.getByTestId("clip-param-strum.speed").querySelector("[role=slider]") as HTMLElement, { key: "ArrowRight" });
    });

    expect(service.activeSong().score).toContain(`pad A chord style=strum voicing=spread strum.speed=0.51`);

    act(() => {
      service.undo();
    });

    expect(service.activeSong().score).not.toContain("strum.speed");
  });

  it("offers phrasing but no style on a melody, and writes its vibrato as one clip edit", () => {
    const service = seededService();

    render(<Harness selection={{ track: "lead", section: "B", occurrence: null, variant: null }} service={service} />);

    expect(screen.queryByTestId("clip-style-select")).toBeNull();
    expect(screen.getByTestId("clip-phrasing")).toBeTruthy();
    expect(screen.getByTestId("clip-param-shape").textContent).toContain("Default (arch)");

    act(() => {
      fireEvent.keyDown(screen.getByTestId("clip-param-vibrato").querySelector("[role=slider]") as HTMLElement, { key: "ArrowRight" });
    });

    expect(service.activeSong().score).toMatch(/lead B .*vibrato=0\.41/u);
  });

  it("keeps a written chord pattern playable through every style change, with picking presets that select their pattern, in one Undo step each", () => {
    const service = seededService();

    service.update(SongScores.with(service, service.activeSong().score.replace(`pad A chord voicing=spread`, `pad A chord "1 . 1 ."`)), "seed", "test");
    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={service} />);

    const choose = (testId: string, option: string): void => {
      fireEvent.click(within(screen.getByTestId(testId)).getByRole("radio", { name: option }));

      const performed = ExpansionEngine.expand(ScoreParser.parse({ text: service.activeSong().score }));

      expect(performed.events.some((event) => event.kind === "note" && event.source.track === "pad" && event.source.section === "A"), option).toBe(true);
    };

    choose("clip-style-select", "Strum");
    expect(service.activeSong().score).toContain(`pad A chord style=strum "d . d ."`);

    choose("clip-style-select", "Fingerpick");
    expect(service.activeSong().score).toContain(`pad A chord style=pick "p m t i p m t i"`);

    choose("clip-param-pick", "arpeggio");
    expect(service.activeSong().score).toContain(`pad A chord style=pick "p t i m a m i t"`);

    choose("clip-style-select", "Piano");
    expect(service.activeSong().score).toContain(`pad A chord style=piano "1 1 1 1 1 1 1 1"`);

    act(() => {
      service.undo();
    });

    expect(service.activeSong().score).toContain(`pad A chord style=pick "p t i m a m i t"`);

    act(() => {
      service.redo();
    });

    expect(service.activeSong().score).toContain(`style=piano`);
  });

  it("shows a picking preset written without a pattern, changes the played pattern and restores the preset with Undo", () => {
    const service = seededService();

    service.update(SongScores.with(service, service.activeSong().score.replace(`pad A chord voicing=spread`, "pad A chord style=pick pick=ballad")), "seed", "test");
    render(<Harness selection={{ track: "pad", section: "A", occurrence: null, variant: null }} service={service} />);

    expect(within(screen.getByTestId("clip-param-pick")).getByRole("radio", { name: "ballad" })).toBeChecked();
    fireEvent.click(within(screen.getByTestId("clip-param-pick")).getByRole("radio", { name: "arpeggio" }));

    expect(service.activeSong().score).toContain(`pad A chord style=pick "p t i m a m i t"`);

    act(() => {
      service.undo();
    });

    expect(service.activeSong().score).toContain("style=pick pick=ballad");
    expect(within(screen.getByTestId("clip-param-pick")).getByRole("radio", { name: "ballad" })).toBeChecked();
  });

  it("shows and edits the style of a clip that plays a reference, writing a local copy", () => {
    const service = seededService();

    service.update(
      SongScores.with(service, service.activeSong().score.replace(`pad B chord voicing=spread`, "pad B @A").replace(`pad A chord voicing=spread`, "pad A chord style=strum voicing=spread")),
      "seed",
      "test",
    );

    render(<Harness selection={{ track: "pad", section: "B", occurrence: null, variant: null }} service={service} />);

    expect(screen.getByTestId("clip-param-strum.speed")).toBeTruthy();

    act(() => {
      fireEvent.keyDown(screen.getByTestId("clip-param-strum.speed").querySelector("[role=slider]") as HTMLElement, { key: "ArrowRight" });
    });

    expect(service.activeSong().score).toMatch(/pad B chord .*style=strum.*strum\.speed=0\.51/u);
    expect(service.activeSong().score).not.toContain("pad B @A");
  });
});
