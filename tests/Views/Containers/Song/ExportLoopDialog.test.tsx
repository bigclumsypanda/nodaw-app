// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ExportLoopDialog } from "@/Views/Containers/Song/ExportLoopDialog";
import { I18nInitializer } from "@/Views/Translations";

describe("ExportLoopDialog", () => {
  beforeEach(() => {
    I18nInitializer.setup("en");
  });

  it("exports with the default format", () => {
    const onExport = vi.fn();

    render(<ExportLoopDialog open onExport={onExport} onOpenChange={() => {}} />);

    expect(screen.getByTestId("export-loop-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("export-loop-confirm"));

    expect(onExport).toHaveBeenCalledWith("wav16");
  });

  it("exports with the chosen format", async () => {
    const onExport = vi.fn();

    render(<ExportLoopDialog open onExport={onExport} onOpenChange={() => {}} />);

    const trigger = screen.getByLabelText("Format");

    fireEvent.pointerDown(trigger, { button: 0, pointerId: 1, pointerType: "mouse" });
    fireEvent.pointerUp(trigger, { button: 0, pointerId: 1, pointerType: "mouse" });

    const option = await screen.findByRole("option", { name: "Ogg Vorbis (LOOPSTART/LOOPLENGTH)" });

    fireEvent.click(option);
    fireEvent.click(screen.getByTestId("export-loop-confirm"));

    await waitFor(() => expect(onExport).toHaveBeenCalledWith("ogg"));
  });

  it("closes without exporting on cancel", () => {
    const onExport = vi.fn();
    const onOpenChange = vi.fn();

    render(<ExportLoopDialog open onExport={onExport} onOpenChange={onOpenChange} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onExport).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
