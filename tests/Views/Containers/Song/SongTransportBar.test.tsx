// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SHOW_AB_COMPARISON } from "@/Views/Config/AppConfig/Config/HiddenFeatures";
import { SongTransportBar } from "@/Views/Containers/Song/SongTransportBar";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { I18nInitializer } from "@/Views/Translations";

function barProps(overrides: Partial<Parameters<typeof SongTransportBar>[0]> = {}): Parameters<typeof SongTransportBar>[0]
{
  const props = {
    playing: false,
    canPlay: true,
    telemetry: new PlaybackTelemetryStore(),
    header: { tempo: 110, keyTonic: "F", keyMode: "minor", meterNum: 4, meterDen: 4 },
    onHeaderChange: vi.fn(),
    looping: false,
    canLoop: true,
    loopRangeLabel: "",
    loudness: null,
    loopExportBlock: null,
    songExportBlock: null,
    canPin: true,
    onTogglePlay: vi.fn(),
    onStop: vi.fn(),
    onToggleLoop: vi.fn(),
    onStopLoop: vi.fn(),
    exportingSong: false,
    onExportSongMp3: vi.fn(),
    onExportLoop: vi.fn(),
    onExportStems: vi.fn(),
    onExportMasteredStems: vi.fn(),
    onExportMidi: vi.fn(),
    onExportGame: vi.fn(),
    onExportDawproject: vi.fn(),
    onExportReaper: vi.fn(),
    onCollectProject: vi.fn(),
    onPinRender: vi.fn(),
    audition: { pinned: false, comparing: false, available: false },
    onAudition: vi.fn(),
    compact: false,
    onToggleCompact: vi.fn(),
    ...overrides,
  };

  return props;
}

function renderBar(overrides: Partial<Parameters<typeof SongTransportBar>[0]> = {})
{
  return render(<SongTransportBar {...barProps(overrides)} />);
}

describe("SongTransportBar", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("shows integrated loudness only once analysis provides it", () => {
    const view = renderBar();

    expect(screen.queryByTestId("transport-loudness")).toBeNull();
    expect(screen.getByTestId("master-meter")).toHaveAttribute("title", "Master peak level");

    view.rerender(<SongTransportBar {...barProps({ loudness: "-14.0 LUFS" })} />);
    expect(screen.getByTestId("transport-loudness")).toHaveTextContent("-14.0 LUFS");
  });

  it("keeps the transport on a single non-wrapping row with named compact entries", () => {
    renderBar({ looping: true, loopRangeLabel: "intro#1 · 0:00.0 – 0:02.1" });

    const toolbar = screen.getByTestId("song-transport");

    expect(toolbar.className).toContain("flex-nowrap");
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
    expect(screen.queryByTestId("transport-audition")).toBeNull();
    expect(screen.getByTestId("transport-loop-range")).toHaveTextContent("intro#1 · 0:00.0 – 0:02.1");
  });

  it("shows the looped sections as a plate whose cross stops the loop, with no picker", () => {
    const onStopLoop = vi.fn();
    const view = renderBar({ looping: true, loopRangeLabel: "B#1 – A#3", onStopLoop });

    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByTestId("transport-loop-stop"));
    expect(onStopLoop).toHaveBeenCalledTimes(1);

    view.rerender(<SongTransportBar {...barProps({ looping: false })} />);
    expect(screen.queryByTestId("transport-loop-range")).toBeNull();
  });

  it("offers every handoff target from one menu", async () => {
    const onExportLoop = vi.fn();
    const onExportStems = vi.fn();
    const onExportMasteredStems = vi.fn();
    const onExportMidi = vi.fn();
    const onExportGame = vi.fn();
    const onExportDawproject = vi.fn();
    const onExportReaper = vi.fn();
    const onCollectProject = vi.fn();

    renderBar({ onExportLoop, onExportStems, onExportMasteredStems, onExportMidi, onExportGame, onExportDawproject, onExportReaper, onCollectProject });

    const open = (): void => {
      const trigger = screen.getByRole("button", { name: "Export" });

      fireEvent.pointerDown(trigger, { button: 0, pointerId: 1 });
      fireEvent.pointerUp(trigger, { button: 0, pointerId: 1 });
    };

    const select = (name: string): void => {
      const item = screen.getByRole("menuitem", { name });

      fireEvent.pointerUp(item, { button: 0, pointerId: 1 });
      fireEvent.click(item);
    };

    open();
    select("Export loop");
    await waitFor(() => expect(onExportLoop).toHaveBeenCalledTimes(1));

    open();
    select("Export stems");
    await waitFor(() => expect(onExportStems).toHaveBeenCalledTimes(1));

    open();
    select("Export mastered stems");
    await waitFor(() => expect(onExportMasteredStems).toHaveBeenCalledTimes(1));

    open();
    select("Export MIDI");
    await waitFor(() => expect(onExportMidi).toHaveBeenCalledTimes(1));

    open();
    select("Export game assets");
    await waitFor(() => expect(onExportGame).toHaveBeenCalledTimes(1));

    open();
    select("Export DAWproject");
    await waitFor(() => expect(onExportDawproject).toHaveBeenCalledTimes(1));

    open();
    select("Export REAPER project");
    await waitFor(() => expect(onExportReaper).toHaveBeenCalledTimes(1));

    open();
    select("Collect project");
    await waitFor(() => expect(onCollectProject).toHaveBeenCalledTimes(1));
  });

  it("exports the song as MP3 with loop off and disables a second request while rendering", async () => {
    const onExportSongMp3 = vi.fn();
    const view = renderBar({ loopExportBlock: "loop", onExportSongMp3 });
    const trigger = screen.getByRole("button", { name: "Export" });

    fireEvent.pointerDown(trigger, { button: 0, pointerId: 1 });
    fireEvent.pointerUp(trigger, { button: 0, pointerId: 1 });
    const item = screen.getByRole("menuitem", { name: "Export song as MP3" });

    expect(item).not.toHaveAttribute("aria-disabled", "true");
    const loop = screen.getByRole("menuitem", { name: "Export loop" });
    expect(loop).toHaveAttribute("aria-disabled", "true");
    fireEvent.pointerMove(loop.parentElement as HTMLElement, { pointerType: "mouse" });
    expect(await screen.findByRole("tooltip")).toHaveTextContent("press Loop beside Stop");
    fireEvent.click(item);
    await waitFor(() => expect(onExportSongMp3).toHaveBeenCalledTimes(1));
    view.unmount();
    renderBar({ exportingSong: true });
    fireEvent.pointerDown(screen.getByRole("button", { name: "Export" }), { button: 0, pointerId: 1 });
    expect(screen.getByRole("menuitem", { name: "Export song as MP3" })).toHaveAttribute("aria-disabled", "true");
  });

  it("disables the export trigger when the surface cannot export", () => {
    renderBar({ loopExportBlock: "engine", songExportBlock: "engine" });

    expect(screen.getByRole("button", { name: "Export" })).toBeDisabled();
  });

  it("types, steps and drags the tempo, writing one change per gesture", () => {
    const onHeaderChange = vi.fn();

    renderBar({ onHeaderChange });

    const chip = screen.getByTestId("transport-tempo");

    fireEvent.keyDown(chip, { key: "ArrowUp", shiftKey: true });
    expect(onHeaderChange).toHaveBeenLastCalledWith({ tempo: 120 });

    fireEvent.pointerDown(chip, { button: 0, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(chip, { clientY: 40, pointerId: 1 });
    expect(chip.textContent).toBe("120 BPM");
    fireEvent.pointerUp(chip, { clientY: 40, pointerId: 1 });
    expect(onHeaderChange).toHaveBeenLastCalledWith({ tempo: 120 });
    expect(onHeaderChange).toHaveBeenCalledTimes(2);

    fireEvent.pointerDown(chip, { button: 0, clientY: 100, pointerId: 1 });
    fireEvent.pointerUp(chip, { clientY: 100, pointerId: 1 });

    const input = screen.getByTestId("transport-tempo-input");

    fireEvent.change(input, { target: { value: "92.5" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);
    expect(onHeaderChange).toHaveBeenLastCalledWith({ tempo: 92.5 });
  });

  it("picks the key on a keyboard, spelled for its mode, and the time signature from presets", async () => {
    const onHeaderChange = vi.fn();

    renderBar({ onHeaderChange });

    fireEvent.click(screen.getByTestId("transport-key"));
    fireEvent.click(await screen.findByTestId("transport-key-1"));
    expect(onHeaderChange).toHaveBeenLastCalledWith({ keyTonic: "C#", keyMode: "minor" });

    fireEvent.click(screen.getByTestId("transport-mode-major"));
    expect(onHeaderChange).toHaveBeenLastCalledWith({ keyTonic: "F", keyMode: "major" });

    fireEvent.click(screen.getByTestId("transport-meter"));
    fireEvent.click(await screen.findByTestId("transport-meter-6/8"));
    expect(onHeaderChange).toHaveBeenLastCalledWith({ meterNum: 6, meterDen: 8 });
  });

  it.skipIf(!SHOW_AB_COMPARISON)("compares A and B: the pin shows it holds A, and A | B switches what plays", () => {
    const onAudition = vi.fn();
    const onPinRender = vi.fn();

    renderBar({ audition: { pinned: true, comparing: false, available: true }, onAudition, onPinRender });

    expect(screen.getByTestId("transport-pin")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("transport-audition-b")).toHaveAttribute("data-state", "on");

    fireEvent.click(screen.getByTestId("transport-audition-a"));
    fireEvent.click(screen.getByRole("button", { name: "Let the pinned sound go" }));

    expect(onAudition).toHaveBeenCalledWith("a");
    expect(onPinRender).toHaveBeenCalledTimes(1);
  });

  it("switches the board between full and compact, saying which it is", () => {
    const onToggleCompact = vi.fn();
    const view = renderBar({ onToggleCompact });

    fireEvent.click(screen.getByRole("button", { name: "Compact board" }));
    expect(onToggleCompact).toHaveBeenCalledTimes(1);

    view.rerender(<SongTransportBar {...barProps({ compact: true, onToggleCompact })} />);
    expect(screen.getByRole("button", { name: "Full board" })).toHaveAttribute("aria-pressed", "true");
  });
});
