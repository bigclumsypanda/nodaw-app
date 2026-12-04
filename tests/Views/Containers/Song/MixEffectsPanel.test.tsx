import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { FxSlotDef } from "@/Domain/Music/Score/Types/ScoreAst";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";
import { MixEffectsPanel } from "@/Views/Containers/Song/MixEffectsPanel";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

const EQ: FxSlotDef = { kind: "eq", name: null, bypass: false, arg: null, bands: [{ hz: 1000, gainDb: 3, q: 1, shape: "bell" }], flags: [], params: {}, words: {} };
const COMP: FxSlotDef = { kind: "comp", name: "glue", bypass: false, arg: null, bands: [], flags: [], params: { thr: -20, ratio: 3 }, words: {} };

function Harness({ slots, telemetry, onApply }: {
  readonly slots: readonly FxSlotDef[];
  readonly telemetry: PlaybackTelemetryStore;
  readonly onApply: (commands: readonly ScoreCommand[]) => void;
})
{
  const [picked, setPicked] = useState(0);

  return <MixEffectsPanel label="lead" role="lead" meterSlot={0} picked={picked} slots={slots} target="lead" telemetry={telemetry} onApply={onApply} onPick={setPicked} />;
}

function open(slots: readonly FxSlotDef[], telemetry = new PlaybackTelemetryStore())
{
  const applied: ScoreCommand[][] = [];
  const onApply = vi.fn((commands: readonly ScoreCommand[]) => void applied.push([...commands]));
  render(<Harness slots={slots} telemetry={telemetry} onApply={onApply} />);

  return { applied, telemetry };
}

describe("MixEffectsPanel", () => {
  it("adds, bypasses, moves and removes effects, each as one chain write", () => {
    const { applied } = open([EQ, COMP]);

    fireEvent.click(screen.getByRole("switch", { name: "Bypass Compressor · glue" }));
    fireEvent.click(screen.getByRole("button", { name: "Move Compressor · glue up" }));
    fireEvent.click(screen.getByTestId("mix-fx-remove-0"));

    expect(applied.map((commands) => commands[0])).toEqual([
      { kind: "setEffects", target: "lead", slots: [EQ, { ...COMP, bypass: true }] },
      { kind: "setEffects", target: "lead", slots: [COMP, EQ] },
      { kind: "setEffects", target: "lead", slots: [COMP] },
    ]);

    fireEvent.click(screen.getByTestId("mix-fx-add-delay"));

    expect(applied.at(-1)?.[0]).toMatchObject({ kind: "setEffects", slots: [EQ, COMP, { kind: "delay", arg: "1/8" }] });
  });

  it("lists the ready-made chains in view, the track's own first, and writes one as the chain", () => {
    const { applied } = open([]);

    fireEvent.click(screen.getByTestId("mix-fx-library-view-chains"));
    const presets = within(screen.getByTestId("mix-fx-library")).getAllByTestId(/^mix-fx-preset-/u);

    expect(presets[0]).toHaveTextContent("Suits this track");

    fireEvent.click(presets[0]!);
    expect(applied.at(-1)?.[0]).toMatchObject({ kind: "setEffects", target: "lead" });
  });

  it("adds an EQ point by double-click on the curve and reshapes one by right-click", () => {
    const { applied } = open([EQ]);

    fireEvent.doubleClick(screen.getByTestId("mix-fx-eq-curve"), { clientX: 0, clientY: 0 });
    fireEvent.contextMenu(screen.getByTestId("mix-fx-eq-point-0"));

    expect(applied[0]?.[0]).toMatchObject({ slots: [{ bands: [EQ.bands[0], { shape: "bell", q: 1 }] }] });
    expect(applied[1]?.[0]).toMatchObject({ slots: [{ bands: [{ hz: 1000, shape: "lowshelf", gainDb: 3 }] }] });
  });

  it("numbers each EQ band on the curve and its row, reads out the selected one and adds a band by button", () => {
    const { applied } = open([{ ...EQ, bands: [...EQ.bands, { hz: 240, gainDb: -8, q: 0.9, shape: "bell" }] }]);

    expect(screen.getByTestId("mix-fx-eq-point-1").textContent).toContain("2");
    expect(screen.queryByTestId("mix-fx-eq-readout")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Select band 2" }));

    expect(screen.getByTestId("mix-fx-eq-band-1").dataset["selected"]).toBe("true");
    expect(screen.getByTestId("mix-fx-eq-readout").textContent).toBe("240 Hz · -8.0 dB · Q 0.90");

    Object.defineProperty(SVGElement.prototype, "setPointerCapture", { configurable: true, value: () => undefined });
    fireEvent.pointerDown(screen.getByTestId("mix-fx-eq-point-0"));
    expect(screen.getByTestId("mix-fx-eq-band-0").dataset["selected"]).toBe("true");

    fireEvent.click(screen.getByTestId("mix-fx-eq-add"));
    expect(applied.at(-1)?.[0]).toMatchObject({ slots: [{ bands: [EQ.bands[0], { hz: 240 }, { shape: "bell", gainDb: 0 }] }] });
  });

  it("shows the compressor's live gain reduction, and removing the last effect removes the chain", () => {
    const telemetry = new PlaybackTelemetryStore();
    const { applied } = open([COMP], telemetry);

    act(() =>
      telemetry.update({
        frame: 10,
        playing: true,
        xruns: 0,
        deviceOk: true,
        callbackMicros: 0,
        meters: [0.5],
        rms: [],
        plugins: [],
        load: null,
        trackLoad: [],
        gainReduction: [4.24],
        realtime: null,
        spectrum: null,
      })
    );

    expect(screen.getByTestId("mix-fx-gain-reduction")).toHaveTextContent("-4.2 dB");

    fireEvent.click(screen.getByTestId("mix-fx-remove-0"));
    expect(applied.at(-1)).toEqual([{ kind: "removeEffects", target: "lead" }]);
  });
});
