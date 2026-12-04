import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { ExportProgress } from "@/Application/Ports/Interfaces/ExportProgress";
import { useExportActivity } from "@/Views/Hooks/Song/useExportActivity";

class ProgressChannel
{
  private listener: ((progress: ExportProgress) => void) | null = null;
  stopped = false;

  listenForExportProgress = (listener: (progress: ExportProgress) => void): Promise<() => void> => {
    this.listener = listener;

    return Promise.resolve(() => {
      this.stopped = true;
    });
  };

  send(progress: ExportProgress): void
  {
    this.listener?.(progress);
  }
}

describe("useExportActivity", () => {
  it("shows the mix, then the render's own progress, then the result", async () => {
    const channel = new ProgressChannel();
    let finish: (message: string) => void = () => undefined;
    let render: (() => void) | null = null;
    const { result } = renderHook(() => useExportActivity(channel));

    act(() => {
      result.current.start({
        title: "Stems",
        failure: (message) => `failed: ${message}`,
        run: (rendering) =>
          new Promise<string>((resolve) => {
            render = rendering;
            finish = resolve;
          }),
      });
    });

    expect(result.current.activity).toMatchObject({ state: "running", phase: "mixing", fraction: null });
    expect(result.current.busy).toBe(true);

    await waitFor(() => expect(render).not.toBeNull());
    act(() => render?.());
    expect(result.current.activity).toMatchObject({ phase: "rendering", fraction: null });

    act(() => channel.send({ pass: 2, done: 30, total: 120 }));
    expect(result.current.activity).toMatchObject({ phase: "rendering", fraction: 0.25, pass: 2 });

    await act(() => {
      finish("Stems exported");

      return Promise.resolve();
    });

    expect(result.current.activity).toEqual({ state: "done", title: "Stems", message: "Stems exported" });
    expect(channel.stopped).toBe(true);
  });

  it("says why an export failed and lets a canceled dialog leave no trace", async () => {
    const channel = new ProgressChannel();
    const { result } = renderHook(() => useExportActivity(channel));

    act(() => {
      result.current.start({ title: "MIDI", failure: (message) => `MIDI export failed: ${message}`, run: () => Promise.reject(new Error("disk full")) });
    });

    await waitFor(() => expect(result.current.activity).toEqual({ state: "failed", title: "MIDI", message: "MIDI export failed: disk full" }));

    act(() => {
      result.current.start({ title: "Loop", failure: (message) => message, run: () => Promise.resolve(null) });
    });

    await waitFor(() => expect(result.current.activity).toBeNull());
  });
});
