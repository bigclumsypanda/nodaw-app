import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ExportProgressBar } from "@/Views/Containers/Song/ExportProgressBar";

describe("ExportProgressBar", () => {
  it("fills with the render's percentage and names the part an export is on", () => {
    render(<ExportProgressBar activity={{ state: "running", title: "Game export", phase: "rendering", fraction: 0.42, pass: 3, startedAt: Date.now() }} onDismiss={vi.fn()} />);

    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "42");
    expect(screen.getByTestId("export-progress")).toHaveTextContent("Rendering part 3 · 42%");
  });

  it("sweeps while the render has not reported and closes on its result", () => {
    const onDismiss = vi.fn();
    const view = render(<ExportProgressBar activity={{ state: "running", title: "Song as MP3", phase: "mixing", fraction: null, pass: 0, startedAt: Date.now() }} onDismiss={onDismiss} />);

    expect(screen.getByRole("progressbar")).not.toHaveAttribute("aria-valuenow");
    expect(screen.getByTestId("export-progress")).toHaveTextContent("Waiting for the automatic mix");

    view.rerender(<ExportProgressBar activity={{ state: "done", title: "Song as MP3", message: "Song exported: /music/a.mp3" }} onDismiss={onDismiss} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
