// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useSyncExternalStore } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { SongAnalysis } from "@/Application/Audio/Types/SongAnalysis";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { TakeAnalyses } from "@/Application/Projects/Takes/Models/TakeAnalyses";
import { TakeCardReader } from "@/Application/Projects/Takes/Models/TakeCardReader";
import { TakeClipStore } from "@/Application/Projects/Takes/Models/TakeClipStore";
import { WorkspaceFileEdits } from "@/Domain/Project/Models/WorkspaceFileEdits";
import { AudioClipBlock } from "@/Views/Containers/Song/AudioClipBlock";
import { AudioClipPanel } from "@/Views/Containers/Song/AudioClipPanel";
import { SongRolePalette } from "@/Views/Models/Song/Models/SongRolePalette";
import type { AudioEditTool } from "@/Views/Models/Song/Types/AudioEditTool";
import { AudioToolContext } from "@/Views/Providers/AudioTool/audio-tool-context";
import { TakeClipsContext } from "@/Views/Providers/TakeClips/take-clips-context";
import { I18nInitializer } from "@/Views/Translations";
import { FakeMusicAnalysisPort } from "@test/Fakes/FakeMusicAnalysisPort";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";
import { SyntheticTake } from "@test/Takes/SyntheticTake";

const TAKE = "e".repeat(64);

const SCORE = `song tempo=120 key=C:minor meter=4/4 swing=0 seed=1 gen=1
form A:8
take B = f1 "takeB.mp3"
track vox take=B stem=vocals role=lead
vox A audio from=9 bars=4 at=3
`;

const SELECTION = { track: "vox", section: "A", occurrence: null, variant: null };

async function setup(): Promise<{ readonly files: ProjectFileService; readonly value: React.ContextType<typeof TakeClipsContext> & object }>
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const created = files.createProject("Clips");
  const added = WorkspaceFileEdits.add(created, [{ name: "takeB.mp3", mediaType: "audio/mpeg", sizeBytes: 1000, sha256: TAKE }], "2026-10-10T00:00:00Z").project;
  const port = new FakeMusicAnalysisPort();

  const analysis = SyntheticTake.analysis({
    tempo: 100,
    tonic: 9,
    mode: "minor",
    sections: [
      { bars: 8, chords: ["9:min"], timbre: 1, loudness: -20, lyrics: null },
      { bars: 8, chords: ["5:maj"], timbre: 5, loudness: -12, lyrics: "hold on" },
    ],
  });

  files.update({ ...added, songs: [{ ...added.songs[0]!, score: SCORE }] }, "take", "files");
  port.requestStatus = { state: "ready" };
  port.analyses.set(TAKE, { ...analysis, version: 2, sha256: TAKE, stems: { drums: "", bass: "", other: "", vocals: "", vocalsClean: [] } } as unknown as SongAnalysis);
  port.stemPeaks = () => Promise.resolve({ seconds: analysis.durationSeconds, peaks: Array.from({ length: 400 }, (_, index) => (index % 7) / 7) });

  const takes = new TakeAnalyses(files, port);
  const cards = new TakeCardReader(takes, files, { readWorkspaceFile: () => Promise.reject(new Error("no bytes")) });
  const clips = new TakeClipStore({ files, takes, cards, port });

  takes.start();
  clips.start();
  await clips.prepare({ clips: [], clean: [], analyses: [TAKE] });

  return { files, value: { clips, takes, cards, files, openContent: vi.fn(), pickFiles: vi.fn(() => Promise.resolve([])) } };
}

function Panel({ files }: { readonly files: ProjectFileService })
{
  const score = useSyncExternalStore((listener) => files.subscribe(listener), () => files.currentSong()?.score ?? "");

  return <AudioClipPanel score={score} selection={SELECTION} />;
}

describe("audio clips in the studio", () => {
  beforeAll(() => {
    Element.prototype.setPointerCapture = vi.fn();
  });

  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("moves a clip by bars and stretches it by its edge, one Undo step each", async () => {
    const { files, value } = await setup();

    const audio = {
      file: "f1",
      take: { take: "B", stem: "vocals" },
      from: 9,
      bars: 4,
      offset: null,
      songBars: 4,
      at: 3,
      beat: 1,
      beats: 4,
      gain: 0,
      fadeIn: 10,
      fadeOut: 10,
      muted: false,
      sectionBars: 8,
      placed: null,
    };

    const column = { index: 0, section: "A", occurrence: 1, variant: null, label: "A", bars: 8, variants: [null], overriddenVariants: [], keyOverride: null, tempoOverride: null, meterOverride: null };
    const piece = { audio, selection: SELECTION, column, cell: column, before: 0, start: 2, bars: 4, seconds: null, continued: false, continues: false, overhangs: false, refused: false };

    render(
      <TakeClipsContext.Provider value={value}>
        <AudioClipBlock cellBars={8} piece={piece} selected={false} tone={SongRolePalette.tone("lead")} width={160} onSelect={vi.fn()} />
      </TakeClipsContext.Provider>,
    );

    const block = screen.getByTestId("song-audio-clip");

    expect(block.style.left).toBe("42px");
    await waitFor(() => expect(block.querySelector("svg")).not.toBeNull());

    fireEvent.pointerDown(block, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(block, { clientX: 141, pointerId: 1 });
    fireEvent.pointerUp(block, { clientX: 141, pointerId: 1 });
    expect(files.currentSong()?.score).toContain("vox A audio from=9 bars=4 at=5");

    fireEvent.pointerDown(block, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(block, { clientX: 181, pointerId: 1 });
    fireEvent.pointerCancel(block, { pointerId: 1 });
    expect(files.currentSong()?.score).toContain("vox A audio from=9 bars=4 at=5");

    const edge = screen.getByTestId("song-audio-clip-edge");

    fireEvent.pointerDown(edge, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 60, pointerId: 1 });
    fireEvent.pointerUp(edge, { clientX: 60, pointerId: 1 });
    expect(files.currentSong()?.score).toContain("vox A audio from=9 bars=2 at=5");

    act(() => files.undo());
    expect(files.currentSong()?.score).toContain("vox A audio from=9 bars=4 at=5");

    fireEvent.pointerDown(edge, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(edge, { clientX: 300, pointerId: 1 });
    fireEvent.pointerUp(edge, { clientX: 300, pointerId: 1 });
    expect(files.currentSong()?.score).toContain("vox A audio from=9 bars=8 at=5");
  });

  it("trims the start, draws fades and sets the gain as the transport's audio tool says", async () => {
    const { files, value } = await setup();

    const audio = {
      file: "f1",
      take: { take: "B", stem: "vocals" },
      from: 9,
      bars: 4,
      offset: null,
      songBars: 4,
      at: 3,
      beat: 1,
      beats: 4,
      gain: 0,
      fadeIn: 10,
      fadeOut: 10,
      muted: false,
      sectionBars: 8,
      placed: null,
    };

    const column = { index: 0, section: "A", occurrence: 1, variant: null, label: "A", bars: 8, variants: [null], overriddenVariants: [], keyOverride: null, tempoOverride: null, meterOverride: null };

    const piece = {
      audio,
      selection: SELECTION,
      column,
      cell: column,
      before: 0,
      start: 2,
      bars: 4,
      seconds: { start: 0, end: 8 },
      continued: false,
      continues: false,
      overhangs: false,
      refused: false,
    };

    const onSelect = vi.fn();

    const block = (tool: AudioEditTool, selected = false) => (
      <TakeClipsContext.Provider value={value}>
        <AudioToolContext.Provider value={{ tool, snap: "bar", track: "vox" }}>
          <AudioClipBlock cellBars={8} piece={piece} selected={selected} tone={SongRolePalette.tone("lead")} width={160} onSelect={onSelect} />
        </AudioToolContext.Provider>
      </TakeClipsContext.Provider>
    );

    const drag = (element: HTMLElement, from: { readonly x: number; readonly y: number }, to: { readonly x: number; readonly y: number }): void => {
      fireEvent.pointerDown(element, { button: 0, clientX: from.x, clientY: from.y, pointerId: 1 });
      fireEvent.pointerMove(element, { clientX: to.x, clientY: to.y, pointerId: 1 });
      fireEvent.pointerUp(element, { clientX: to.x, clientY: to.y, pointerId: 1 });
    };

    const { rerender } = render(block("move"));
    const clip = screen.getByTestId("song-audio-clip");

    clip.getBoundingClientRect = () => DOMRect.fromRect({ x: 42, y: 0, width: 76, height: 40 });

    drag(screen.getByTestId("song-audio-clip-start"), { x: 100, y: 10 }, { x: 120, y: 10 });
    expect(files.currentSong()?.score).toContain("vox A audio from=10 bars=3 at=4");

    rerender(block("fade"));
    expect(screen.queryByTestId("song-audio-clip-start")).not.toBeInTheDocument();
    drag(clip, { x: 45, y: 10 }, { x: 48, y: 10 });
    expect(files.currentSong()?.score).toContain("fadein=600");

    rerender(block("cut"));
    fireEvent.pointerMove(clip, { clientX: 42 + 2 * 20 + 3, clientY: 10 });
    expect(screen.getByTestId("song-audio-clip-cut")).toHaveTextContent("Trim the start here");
    fireEvent.pointerLeave(clip);
    expect(screen.queryByTestId("song-audio-clip-cut")).not.toBeInTheDocument();

    rerender(block("cut", true));
    fireEvent.pointerMove(clip, { clientX: 42 + 2 * 20 + 3, clientY: 10 });
    fireEvent.pointerDown(clip, { button: 0, clientX: 42 + 2 * 20 + 3, pointerId: 1 });
    fireEvent.pointerUp(clip, { button: 0, clientX: 42 + 2 * 20 + 3, pointerId: 1 });
    fireEvent.click(clip);
    expect(files.currentSong()?.score).toMatch(/vox A audio from=11 bars=2 at=5/u);
    expect(onSelect).not.toHaveBeenCalled();

    rerender(block("gain"));
    expect(screen.getByTestId("song-audio-clip-gain-line")).toHaveTextContent("0 dB");
    fireEvent.pointerDown(clip, { button: 0, clientX: 60, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(clip, { clientX: 60, clientY: 26, pointerId: 1 });
    expect(screen.getByTestId("song-audio-clip-readout")).toHaveTextContent("+3 dB");
    fireEvent.pointerUp(clip, { clientX: 60, clientY: 26, pointerId: 1 });
    expect(screen.queryByTestId("song-audio-clip-readout")).not.toBeInTheDocument();
    expect(files.currentSong()?.score).toContain("gain=3");
  });

  it("shows the take's sections, the song key's transposition and writes the clip's options", async () => {
    const { files, value } = await setup();

    render(
      <TakeClipsContext.Provider value={value}>
        <Panel files={files} />
      </TakeClipsContext.Provider>,
    );

    expect(await screen.findByText("Song key (+3)")).toBeInTheDocument();
    expect(screen.getByText("of the file's 16 bars")).toBeInTheDocument();

    const sections = await screen.findByRole("group", { name: "The file's sections" });

    fireEvent.click(within(sections).getAllByRole("button")[0]!);
    expect(files.currentSong()?.score).toMatch(/vox A audio from=1 bars=8 at=3/u);
    expect(await screen.findByText(/stops after 6 of its 8 bars: the song ends/)).toBeInTheDocument();

    expect(screen.getByTestId("audio-clip-separation")).toHaveTextContent("Preparing the clip…");
    fireEvent.click(screen.getByRole("radio", { name: "Clean" }));
    expect(await screen.findByText("Waiting for the clean vocal")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Fast" }));
    expect(files.currentSong()?.score).toContain("separation=fast");
    fireEvent.click(screen.getByRole("switch", { name: "Reverse" }));
    expect(files.currentSong()?.score).toContain("reverse=on");
    fireEvent.click(screen.getByRole("switch", { name: "Reverse" }));
    expect(files.currentSong()?.score).not.toContain("reverse=");
    fireEvent.click(screen.getByRole("switch", { name: "Warp to the song's tempo" }));
    expect(files.currentSong()?.score).toContain("warp=off");
    fireEvent.click(screen.getByTestId("audio-clip-mute"));
    expect(files.currentSong()?.score).toContain("mute=on");
    expect(screen.getByTestId("audio-clip-mute")).toHaveAttribute("aria-pressed", "true");
  });

  it("edits a file played as it is by seconds and song bars, and warps it from the take's first bar", async () => {
    const { files, value } = await setup();
    const asIs = SCORE.replace("stem=vocals role=lead", "stem=original role=keys").replace("vox A audio from=9 bars=4 at=3", "vox A audio warp=off offset=2");

    files.update({ ...files.get(), songs: [{ ...files.get().songs[0]!, score: asIs }] }, "as is", "song");

    render(
      <TakeClipsContext.Provider value={value}>
        <Panel files={files} />
      </TakeClipsContext.Provider>,
    );

    const offset = await screen.findByRole("textbox", { name: "From second" });

    expect(offset).toHaveValue("2");
    expect(screen.queryByRole("textbox", { name: "From bar" })).not.toBeInTheDocument();

    fireEvent.change(offset, { target: { value: "3.25" } });
    fireEvent.blur(offset);
    expect(files.currentSong()?.score).toContain("vox A audio warp=off offset=3.25");

    const bars = screen.getByRole("textbox", { name: "Song bars" });

    fireEvent.change(bars, { target: { value: "4" } });
    fireEvent.blur(bars);
    expect(files.currentSong()?.score).toContain("bars=4");

    fireEvent.click(screen.getByRole("switch", { name: "Warp to the song's tempo" }));
    expect(files.currentSong()?.score).toMatch(/vox A audio bars=16 from=1\n/u);
  });
});
