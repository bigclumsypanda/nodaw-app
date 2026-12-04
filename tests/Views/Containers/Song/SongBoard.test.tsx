import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlaybackFormParts } from "@/Application/Audio/Models/PlaybackFormParts";
import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import { ExpansionEngine } from "@/Domain/Music/Expansion/Models/ExpansionEngine";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import { ScoreTransactionEngine } from "@/Domain/Transactions/Models/ScoreTransactionEngine";
import { SongBoard, type SongBoardProps } from "@/Views/Containers/Song/SongBoard";
import { SONG_BOARD_COMPACT_ROW_HEIGHT, SONG_BOARD_TRACK_HEADER_WIDTH, SONG_BOARD_ZOOM_FACTOR } from "@/Views/Models/Song/Config/SongBoardZoomConfig";
import { EMPTY_SONG_SELECTION } from "@/Views/Models/Song/Config/SongSelectionDefaults";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";
import { SongBoardZoom } from "@/Views/Models/Song/Models/SongBoardZoom";
import { SongEffectsFocus } from "@/Views/Models/Song/Models/SongEffectsFocus";
import { EditLockContext } from "@/Views/Providers/EditLock/edit-lock-context";
import { EXAMPLE_SCORE } from "@test/ScoreFixtures";

function frozenScore(): string
{
  const result = ScoreTransactionEngine.applyBatch(EXAMPLE_SCORE, [{ kind: "freezeClip", address: { track: "drums", section: "A", occurrence: null, variant: null } }]);

  if (!result.ok) {
    throw new Error(result.error);
  }

  return result.text;
}

const VARIANT_OVERRIDE_SCORE = `song tempo=100 key=C:major meter=4/4 seed=1 gen=1
form A:8 A:8
chords A: I | V
track lead sound=synth/saw-lead role=lead
lead A melody "1 2 3 4"
lead A/calm melody "1 2 3 4"
lead A#2 melody "5 6 7 1'"
mix lead level=0
`;

function telemetryAt(frame: number): EngineTelemetry
{
  return { frame, playing: false, xruns: 0, deviceOk: true, callbackMicros: 0, meters: [], rms: [], plugins: [], load: null, trackLoad: [], gainReduction: [], realtime: null, spectrum: null };
}

function boardProps(score: string, overrides: Partial<SongBoardProps> = {}): SongBoardProps
{
  const parsed = ScoreParser.parse({ text: score });
  const performed = ExpansionEngine.expand(parsed);
  const parts = PlaybackFormParts.build(parsed, performed);

  return {
    score,
    parts,
    performed,
    effectsFocus: new SongEffectsFocus(),
    onEffects: () => undefined,
    telemetry: new PlaybackTelemetryStore(),
    selection: EMPTY_SONG_SELECTION,
    loop: null,
    trackOrder: [],
    trackMix: () => ({ mute: false, solo: false }),
    songKey: "song-board-test",
    onSeek: vi.fn(),
    onSelectPart: vi.fn(),
    onSelectTrack: vi.fn(),
    onSelectCell: vi.fn(),
    onAuditionVariant: vi.fn(),
    onKeepVariant: vi.fn(),
    onToggleMute: vi.fn(),
    onToggleSolo: vi.fn(),
    onSetLevel: vi.fn(),
    onMoveFormEntry: vi.fn(),
    onDuplicateFormEntry: vi.fn(),
    onRemoveFormEntry: vi.fn(),
    onMoveTrack: vi.fn(),
    onMoveLayer: vi.fn(),
    onAddLayer: vi.fn(),
    onRemoveLayer: vi.fn(),
    onRemoveTrack: vi.fn(),
    onDuplicateTrack: vi.fn(),
    onClearClips: vi.fn(),
    onRemoveClip: vi.fn(),
    onReorderTracks: vi.fn(),
    onShowSound: vi.fn(),
    onAddTrack: vi.fn(),
    onClearSelection: vi.fn(),
    onAutomation: vi.fn(),
    ...overrides,
  };
}

describe("SongBoard", () => {
  it("renders form-entry columns, role groups, tracks and layer child rows", () => {
    render(<SongBoard {...boardProps(EXAMPLE_SCORE)} />);

    expect(screen.getByTestId("song-board")).toBeTruthy();
    expect(screen.getByTestId("song-section-0")).toBeTruthy();
    expect(screen.getByTestId("song-section-5")).toBeTruthy();
    expect(screen.getByTestId("song-track-pad")).toBeTruthy();
    expect(screen.getByTestId("song-track-bass")).toBeTruthy();
    expect(screen.getByTestId("song-track-drums")).toBeTruthy();
    expect(screen.getByTestId("song-track-lead")).toBeTruthy();

    const layer = screen.getByTestId("song-track-drums/intense");

    expect(layer.textContent).toContain("L2");
    expect(screen.getByTestId("song-cell-lead-A#2")).toBeTruthy();
  });

  it("marks a track whose own sound is missing and says what plays instead, but not a replaced drum lane", () => {
    const missing = {
      kind: "pack" as const,
      track: "lead",
      requested: "sfz/vcsl/flute",
      resolved: "synth/saw-lead",
      reason: "missing-pack" as const,
      message: "lead: `sfz/vcsl/flute` is not available (missing-pack); using `synth/saw-lead`.",
    };

    const lane = { kind: "drumLane" as const, track: "drums", requested: "p", resolved: "h", reason: "missing-drum-lane" as const, message: "drums: no `p` lane; playing `h` instead." };

    render(<SongBoard {...boardProps(EXAMPLE_SCORE, { warnings: [missing, lane] })} />);

    expect(screen.getByTestId("song-track-sound-missing-lead")).toBeTruthy();
    expect(screen.getByTestId("song-track-sound-lead").textContent).toContain("Missing");
    expect(screen.getByTestId("song-track-sound-lead").getAttribute("title")).toContain("using `synth/saw-lead`");
    expect(screen.queryByTestId("song-track-sound-missing-drums")).toBeNull();
    expect(screen.queryByTestId("song-track-sound-missing-pad")).toBeNull();
  });

  it("adds an empty instrument track of the role picked in Add track", () => {
    const onAddTrack = vi.fn();

    render(<SongBoard {...boardProps(VARIANT_OVERRIDE_SCORE, { onAddTrack })} />);

    fireEvent.keyDown(screen.getByTestId("song-add-track"), { key: "Enter" });
    fireEvent.click(screen.getByTestId("song-add-track-bass"));

    expect(onAddTrack).toHaveBeenCalledWith("bass");
  });

  it("opens an empty repeat of a section whose other repeat has its own clip as that repeat", () => {
    const onSelectCell = vi.fn();

    const score = `song tempo=100 key=C:major meter=4/4 seed=1 gen=1
form A:4 B:4 B:4
chords A: I
chords B: V
track lead sound=synth/saw-lead role=lead
lead A melody "1 2 3 4"
lead B#2 melody "5 6 7 1'"
`;

    render(<SongBoard {...boardProps(score, { onSelectCell })} />);
    fireEvent.click(screen.getByTestId("song-cell-lead-B#1"));

    expect(onSelectCell.mock.calls[0]?.[0]).toMatchObject({ track: "lead", section: "B", occurrence: 1 });
  });

  it("marks occurrence overrides and frozen clips and draws performed mini notes", () => {
    render(<SongBoard {...boardProps(frozenScore())} />);

    expect(screen.getByTestId("song-cell-override-lead-A#2")).toBeTruthy();
    expect(screen.getByTestId("song-cell-frozen-drums-A#1")).toBeTruthy();
    expect(screen.getByTestId("song-cell-frozen-drums-A#2")).toBeTruthy();
    expect(screen.getByTestId("song-cell-drums-A#1").querySelector("path")?.getAttribute("d")).toMatch(/^M/);
  });

  it("auditions a variant chip on the first click and keeps it on the second", () => {
    const onAuditionVariant = vi.fn();
    const onKeepVariant = vi.fn();
    const props = boardProps(EXAMPLE_SCORE, { onAuditionVariant, onKeepVariant });
    const view = render(<SongBoard {...props} />);
    const chips = (): readonly HTMLElement[] => screen.getAllByRole("button", { name: "Variant calm of B" });

    fireEvent.click(chips()[0] ?? document.body);
    expect(onAuditionVariant).toHaveBeenCalledWith(2, "calm");
    expect(onKeepVariant).not.toHaveBeenCalled();

    view.rerender(<SongBoard {...props} selection={{ ...EMPTY_SONG_SELECTION, previewVariant: { columnIndex: 2, variant: "calm" } }} />);
    fireEvent.click(chips()[0] ?? document.body);
    expect(onKeepVariant).toHaveBeenCalledWith(2, "calm");
  });

  it("disables keeping a variant whose group has occurrence overrides and explains why", async () => {
    const onAuditionVariant = vi.fn();
    const onKeepVariant = vi.fn();

    render(
      <SongBoard
        {...boardProps(VARIANT_OVERRIDE_SCORE, {
          onAuditionVariant,
          onKeepVariant,
          selection: { ...EMPTY_SONG_SELECTION, previewVariant: { columnIndex: 0, variant: "calm" } },
        })}
      />,
    );

    const chip = screen.getAllByRole("button", { name: "Variant calm of A" })[0] ?? document.body;

    expect((chip as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(chip);
    expect(onKeepVariant).not.toHaveBeenCalled();

    fireEvent.click(screen.getAllByRole("button", { name: "Variant A of A" })[0] ?? document.body);
    expect(onAuditionVariant).toHaveBeenCalledWith(0, null);

    fireEvent.pointerMove(screen.getByTestId("variant-keep-blocked-0:calm"));
    expect(await screen.findByText("Cannot keep: some repeats of this section have their own changes; remove them first.")).toBeTruthy();
  });

  it("toggles live mute and solo from the track headers without selecting the track", () => {
    const onToggleMute = vi.fn();
    const onToggleSolo = vi.fn();
    const onSelectTrack = vi.fn();

    render(
      <SongBoard
        {...boardProps(EXAMPLE_SCORE, {
          onToggleMute,
          onToggleSolo,
          onSelectTrack,
          trackMix: (track) => (track === "pad" ? { mute: true, solo: false } : { mute: false, solo: false }),
        })}
      />,
    );

    expect(screen.getByRole("button", { name: "Mute pad" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Solo bass" }));
    expect(onToggleSolo).toHaveBeenCalledWith("bass", true);

    fireEvent.click(screen.getByRole("button", { name: "Mute lead" }));
    expect(onToggleMute).toHaveBeenCalledWith("lead", true);
    expect(onSelectTrack).not.toHaveBeenCalled();
  });

  it("keeps mute, solo and the fader live while the edit lock holds; the sound picker waits", () => {
    const onToggleSolo = vi.fn();
    const onSetLevel = vi.fn();

    render(
      <EditLockContext.Provider value={{ locked: true, playback: false, agent: true }}>
        <SongBoard {...boardProps(EXAMPLE_SCORE, { onToggleSolo, onSetLevel })} />
      </EditLockContext.Provider>,
    );

    expect(screen.getByTestId("song-track-sound-bass")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Solo bass" }));
    fireEvent.keyDown(screen.getByRole("slider", { name: "bass level" }), { key: "ArrowUp" });

    expect(onToggleSolo).toHaveBeenCalledWith("bass", true);
    expect(onSetLevel).toHaveBeenCalledWith("bass", expect.any(Number));
  });

  it("selects a column on click, a range on Shift and adds one on Ctrl", () => {
    const onSelectPart = vi.fn();

    render(<SongBoard {...boardProps(EXAMPLE_SCORE, { onSelectPart })} />);

    fireEvent.click(screen.getByRole("button", { name: "Loop A#1" }));
    expect(onSelectPart).toHaveBeenCalledWith({ section: "A", occurrence: 1, variant: null }, "single");

    fireEvent.click(screen.getByRole("button", { name: "Loop B#1" }), { shiftKey: true });
    expect(onSelectPart).toHaveBeenLastCalledWith({ section: "B", occurrence: 1, variant: null }, "range");

    fireEvent.click(screen.getByRole("button", { name: "Loop B#1" }), { ctrlKey: true });
    expect(onSelectPart).toHaveBeenLastCalledWith({ section: "B", occurrence: 1, variant: null }, "toggle");
  });

  it("draws the loop bracket over the looped columns and the playhead over the position", () => {
    const props = boardProps(EXAMPLE_SCORE);
    const first = props.parts[1];
    const second = props.parts[2];
    const third = props.parts[3];

    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(third).toBeDefined();

    render(<SongBoard {...props} loop={{ start: first?.startFrame ?? 0, end: third?.startFrame ?? 0 }} />);

    expect(screen.getByTestId("song-loop-bracket-1")).toBeTruthy();
    expect(screen.getByTestId("song-loop-bracket-2")).toBeTruthy();
    expect(screen.queryByTestId("song-loop-bracket-0")).toBeNull();
    expect(screen.getByTestId("song-playhead").style.transform).toBe("translateX(0px)");

    act(() => props.telemetry.update(telemetryAt(first?.startFrame ?? 0)));
    expect(screen.getByTestId("song-playhead").style.transform).toBe(`translateX(${SongBoardZoom.columnWidth(4, 26)}px)`);
  });

  it("seeks from the ruler and the dragged playhead, holding the target until the engine reports it", () => {
    const onSeek = vi.fn();
    const props = boardProps(EXAMPLE_SCORE, { onSeek });
    const intro = props.parts[0];
    const last = props.parts[props.parts.length - 1];
    const introWidth = SongBoardZoom.columnWidth(4, 26);
    const middle = SONG_BOARD_TRACK_HEADER_WIDTH + introWidth / 2;

    render(<SongBoard {...props} />);

    const ruler = screen.getByRole("slider", { name: "Playback position" });

    fireEvent.pointerDown(ruler, { button: 0, clientX: middle, pointerId: 1 });
    fireEvent.pointerUp(ruler, { button: 0, clientX: middle, pointerId: 1 });

    expect(onSeek).toHaveBeenLastCalledWith(Math.round(((intro?.startFrame ?? 0) + (intro?.endFrame ?? 0)) / 2));
    expect(screen.getByTestId("song-playhead").style.transform).toBe(`translateX(${introWidth / 2}px)`);

    const handle = screen.getByTestId("song-playhead-handle");

    fireEvent.pointerDown(handle, { button: 0, clientX: middle, pointerId: 2 });
    fireEvent.pointerMove(handle, { clientX: SONG_BOARD_TRACK_HEADER_WIDTH + introWidth, pointerId: 2 });
    fireEvent.pointerUp(handle, { clientX: SONG_BOARD_TRACK_HEADER_WIDTH + introWidth, pointerId: 2 });

    expect(onSeek).toHaveBeenLastCalledWith(props.parts[1]?.startFrame);

    fireEvent.keyDown(ruler, { key: "End" });

    expect(onSeek).toHaveBeenLastCalledWith(last?.endFrame);
  });

  it("fits the song to the board width on first load", () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
    const bars = [4, 8, 8, 8, 8, 4];

    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1000 });

    try {
      const view = render(<SongBoard {...boardProps(EXAMPLE_SCORE)} />);

      expect(screen.getByTestId("song-board-zoom").textContent).toBe(`${SongBoardZoom.fitPixelsPerBar(1000, bars)} px/bar`);

      view.unmount();
      Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 2000 });
      render(<SongBoard {...boardProps(EXAMPLE_SCORE)} />);
      expect(screen.getByTestId("song-board-zoom").textContent).toBe(`${SongBoardZoom.fitPixelsPerBar(2000, bars)} px/bar`);
    } finally {
      if (descriptor === undefined) {
        Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
      } else {
        Object.defineProperty(HTMLElement.prototype, "clientWidth", descriptor);
      }
    }
  });

  it("opens the drawer's Sound tab from a track's sound button", () => {
    const onShowSound = vi.fn();

    render(<SongBoard {...boardProps(EXAMPLE_SCORE, { onShowSound })} />);
    fireEvent.click(screen.getByTestId("song-track-sound-lead"));

    expect(onShowSound).toHaveBeenCalledWith("lead");
  });

  it("draws a track's automation lane per target and writes point moves, added lines and removals", () => {
    const onAutomation = vi.fn();
    const text = `${EXAMPLE_SCORE}\nauto pad.filter A 0.8 -> 0`;

    render(<SongBoard {...boardProps(text, { onAutomation })} />);

    expect(screen.getByTestId("song-automation-pad-filter")).toBeTruthy();
    expect(screen.getByTestId("song-automation-point-pad-filter-A#1-0")).toBeTruthy();
    expect(screen.getByTestId("song-automation-point-pad-filter-A#2-1")).toBeTruthy();
    expect(screen.queryByTestId("song-automation-point-pad-filter-B#1-0")).toBeNull();

    fireEvent.doubleClick(screen.getByTestId("song-automation-cell-pad-filter-B#1"));
    expect(onAutomation.mock.lastCall?.[0]).toMatchObject([{ kind: "setAutomation", lane: { section: "B", target: "filter" } }]);

    fireEvent.contextMenu(screen.getByTestId("song-automation-point-pad-filter-A#1-0"));
    expect(onAutomation.mock.lastCall?.[0]).toMatchObject([{ kind: "setAutomation", lane: { section: "A", points: [{ bar: null, beat: 1, value: 0 }] } }]);

    fireEvent.click(screen.getByRole("button", { name: "Remove Filter automation" }));
    expect(onAutomation).toHaveBeenLastCalledWith([{ kind: "removeAutomation", track: "pad", target: "filter", section: null, occurrence: null }]);
  });

  it("draws the buses' and the master's lanes under the tracks and names a macro lane", () => {
    const onAutomation = vi.fn();
    const text = `${EXAMPLE_SCORE}\nmacro pad.swell = mix.level range=-12..0 default=-6\nauto pad.swell A 0 -> 1\nauto master.filter B 0 -> 0.8\nauto bus:drums.level A -6 -> 0`;

    render(<SongBoard {...boardProps(text, { onAutomation })} />);

    const mix = screen.getByTestId("song-board-mix-automation");

    expect(within(mix).getByText("Master · Filter automation")).toBeTruthy();
    expect(within(mix).getByText("drums bus · Level automation")).toBeTruthy();
    expect(screen.getByText("Swell (macro) automation")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Remove Master · Filter automation" }));
    expect(onAutomation).toHaveBeenLastCalledWith([{ kind: "removeAutomation", track: "master", target: "filter", section: null, occurrence: null }]);
  });

  it("lists a track's effects under its fader with on/off and shows a clicked one in the drawer's Effects tab", () => {
    const focus = new SongEffectsFocus();
    const onEffects = vi.fn();

    render(<SongBoard {...boardProps(`${EXAMPLE_SCORE}fx pad = eq 300:-3 | comp@glue thr=-18 ratio=4\n`, { effectsFocus: focus, onEffects })} />);

    expect(screen.getByTestId("song-track-effect-pad-0")).toHaveTextContent("EQ300 Hz -3");
    expect(screen.getByTestId("song-track-effect-pad-1")).toHaveTextContent("glue-18.0 dB · 4.0:1");
    expect(screen.getByTestId("song-track-effects-add-bass")).toHaveTextContent("Add effect");

    fireEvent.click(screen.getByTestId("song-track-effect-switch-pad-1"));

    expect(onEffects).toHaveBeenCalledWith([
      expect.objectContaining({ kind: "setEffects", target: "pad", slots: [expect.objectContaining({ bypass: false }), expect.objectContaining({ bypass: true })] }),
    ]);

    fireEvent.click(screen.getByTestId("song-track-effect-pad-1"));
    expect(focus.state()).toEqual({ target: "pad", slot: 1 });
    expect(focus.shown()).toBe(1);

    fireEvent.click(screen.getByTestId("song-track-effect-pad-1"));
    expect(focus.shown()).toBe(2);
    fireEvent.click(screen.getByTestId("song-track-effects-add-bass"));
    expect(focus.state()).toEqual({ target: "bass", slot: -1 });
  });

  it("zooms the time around the pointer with Ctrl and the wheel, scrolls sideways with Shift and drags the view with the middle button", () => {
    render(<SongBoard {...boardProps(EXAMPLE_SCORE)} />);

    const scroll = screen.getByTestId("song-board-scroll");
    const zoom = screen.getByTestId("song-board-zoom");
    const before = Number.parseInt(zoom.textContent ?? "", 10);

    fireEvent.wheel(scroll, { ctrlKey: true, deltaY: -100, clientX: SONG_BOARD_TRACK_HEADER_WIDTH + 50 });

    expect(zoom.textContent).toBe(`${SongBoardZoom.scale(before, SONG_BOARD_ZOOM_FACTOR)} px/bar`);
    expect(screen.getByRole("button", { name: "Fit" })).toHaveAttribute("aria-pressed", "false");

    const held = (SongBoardZoom.columnWidth(4, SongBoardZoom.scale(before, SONG_BOARD_ZOOM_FACTOR)) * 50) / SongBoardZoom.columnWidth(4, before) - 50;

    expect(scroll.scrollLeft).toBeCloseTo(held);

    fireEvent.wheel(scroll, { shiftKey: true, deltaY: 120 });
    expect(scroll.scrollLeft).toBeCloseTo(held + 120);

    fireEvent.pointerDown(scroll, { button: 1, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(window, { clientX: 260, clientY: 200 });
    fireEvent.pointerUp(window);
    expect(scroll.scrollLeft).toBeCloseTo(held + 160);
  });

  it("draws the compact board: short rows, effects and automation lanes counted instead of drawn", () => {
    const focus = new SongEffectsFocus();
    const text = `${EXAMPLE_SCORE}fx pad = eq 300:-3 | comp@glue thr=-18 ratio=4\nauto pad.filter A 0.8 -> 0\nauto master.filter B 0 -> 0.8\n`;

    render(<SongBoard {...boardProps(text, { effectsFocus: focus, compact: true })} />);

    expect(screen.getByTestId("song-track-pad").style.height).toBe(`${SONG_BOARD_COMPACT_ROW_HEIGHT}px`);
    expect(screen.getByTestId("song-cell-pad-A#1").style.height).toBe(`${SONG_BOARD_COMPACT_ROW_HEIGHT}px`);
    expect(screen.getByTestId("song-track-sound-pad")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mute pad" })).toBeTruthy();
    expect(screen.getByRole("slider", { name: "pad level" })).toBeTruthy();

    expect(screen.queryByTestId("song-track-effects-pad")).toBeNull();
    expect(screen.queryByTestId("song-track-effects-add-bass")).toBeNull();
    expect(screen.queryByTestId("song-automation-pad-filter")).toBeNull();
    expect(screen.queryByTestId("song-board-mix-automation")).toBeNull();
    expect(screen.getByTestId("song-track-compact-automation-pad")).toHaveTextContent("1");
    expect(screen.getByTestId("song-board-compact-mix-automation")).toHaveTextContent("1 bus or master lane");

    fireEvent.click(screen.getByTestId("song-track-compact-effects-pad"));
    expect(screen.getByTestId("song-track-compact-effects-pad")).toHaveTextContent("2");
    expect(focus.state()).toEqual({ target: "pad", slot: -1 });
  });
});
