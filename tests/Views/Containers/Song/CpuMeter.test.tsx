import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { EngineTelemetry } from "@/Application/Ports/Interfaces/EngineTelemetry";
import { CpuMeter } from "@/Views/Containers/Song/CpuMeter";
import { PlaybackTelemetryStore } from "@/Views/Models/Song/Models/PlaybackTelemetryStore";

function telemetry(load: EngineTelemetry["load"], trackLoad: readonly number[]): EngineTelemetry
{
  return { frame: 0, playing: true, xruns: 0, deviceOk: true, callbackMicros: 0, meters: [], rms: [], plugins: [], load, trackLoad, gainReduction: [], realtime: "rtkit", spectrum: null };
}

describe("CpuMeter", () => {
  it("shows the callback load and names the heaviest tracks and the rest of the mix", async () => {
    const store = new PlaybackTelemetryStore();

    render(<CpuMeter telemetry={store} trackIds={() => ["bass", "piano", "pad"]} />);

    expect(screen.queryByTestId("cpu-meter")).toBeNull();

    act(() => store.update(telemetry({ average: 41.6, p99: 75, peak: 88 }, [2.5, 18, 0])));

    expect(screen.getByTestId("cpu-meter")).toHaveTextContent("CPU 42% · peak 88%");
    expect(screen.getByTestId("cpu-meter").className).toContain("text-warning");

    fireEvent.focus(screen.getByTestId("cpu-meter"));

    const details = await screen.findAllByTestId("cpu-meter-details");

    expect(details[0]).toHaveTextContent(/piano.*18%.*bass.*2\.5%.*Mixing.*21%/u);
    expect(details[0]).toHaveTextContent("Near the limit");
  });

  it("counts an export or a preparation while nothing plays: one number for all of NoDAW", async () => {
    const store = new PlaybackTelemetryStore();
    const usage = { getMemoryUsage: () => Promise.resolve(null), getCpuUsage: () => Promise.resolve(96.2), getSystemMemory: () => Promise.resolve(null) };

    render(<CpuMeter telemetry={store} trackIds={() => []} usage={usage} />);

    expect(await screen.findByTestId("cpu-meter")).toHaveTextContent("CPU 96% · peak 96%");
    expect(screen.getByTestId("cpu-meter").className).toContain("text-destructive");

    act(() => store.update(telemetry({ average: 20, p99: 30, peak: 35 }, [])));
    expect(screen.getByTestId("cpu-meter")).toHaveTextContent("CPU 96%");
  });

  it("stays plain under 30 %, turns amber from 30 % and red only from 55 %", () => {
    const store = new PlaybackTelemetryStore();

    render(<CpuMeter telemetry={store} trackIds={() => []} />);

    act(() => store.update(telemetry({ average: 25, p99: 40, peak: 45 }, [])));
    expect(screen.getByTestId("cpu-meter").className).not.toMatch(/text-(warning|destructive)/u);

    act(() => store.update(telemetry({ average: 40, p99: 60, peak: 70 }, [])));
    expect(screen.getByTestId("cpu-meter").className).toContain("text-warning");

    act(() => store.update(telemetry({ average: 56, p99: 70, peak: 80 }, [])));
    expect(screen.getByTestId("cpu-meter").className).toContain("text-destructive");
  });
});
