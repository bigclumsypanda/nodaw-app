import { describe, expect, it, vi } from "vitest";

import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

function telemetry(frame: number, meters: readonly number[]): EngineTelemetry
{
  return { frame, playing: true, xruns: 0, deviceOk: true, callbackMicros: 0, meters, rms: [], plugins: [], load: null, trackLoad: [], gainReduction: [], realtime: null, spectrum: null };
}

describe("PlaybackTelemetryStore", () => {
  it("notifies only when position, play state or a meter changes", () => {
    const store = new PlaybackTelemetryStore();
    const listener = vi.fn();

    store.subscribe(listener);
    store.update(telemetry(480, [0.5, 0.2, 0.3]));
    store.update(telemetry(480, [0.5, 0.2, 0.3]));

    expect(listener).toHaveBeenCalledTimes(1);

    store.update(telemetry(480, [0.6, 0.2, 0.3]));

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("reads track meters by plan index and the master pair from the end, peaks over full scale kept", () => {
    const store = new PlaybackTelemetryStore();

    store.update(telemetry(0, [0.25, 1.4, 0.75]));

    expect(store.meter(0)).toBe(0.25);
    expect(store.meter(-1)).toBe(0);
    expect(store.meter(7)).toBe(0);
    expect(store.meter("masterLeft")).toBe(1.4);
    expect(store.meter("masterRight")).toBe(0.75);
  });
});
