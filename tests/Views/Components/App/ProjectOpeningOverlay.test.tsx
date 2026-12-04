import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProjectOpeningOverlay } from "@/Views/Components/App/ProjectOpeningOverlay";

describe("ProjectOpeningOverlay", () => {
  it("names the project and what it waits for", () => {
    const { rerender } = render(<ProjectOpeningOverlay name="Demo" phase="file" />);

    expect(screen.getByRole("status")).toHaveClass("fixed");

    expect(screen.getByRole("status")).toHaveTextContent("Opening Demo");
    expect(screen.getByRole("status")).toHaveTextContent("Reading the project file…");

    rerender(<ProjectOpeningOverlay name="Bridge" phase="switch" />);
    expect(screen.getByRole("status")).toHaveTextContent("Opening Bridge");
    expect(screen.getByRole("status")).toHaveTextContent("Starting plugins and loading samples");
    expect(screen.getByRole("status")).toHaveClass("absolute");
    expect(screen.getByRole("status")).not.toHaveClass("fixed");
  });

  it("shows one bar over the plugins and the tracks, counting the step under way, and lets the tracks play live", () => {
    const skip = vi.fn();
    const starting = { total: 3, ready: 1, seconds: 8, starting: ["Surge XT", "Surge XT"].map((name) => ({ name, stage: "waiting" as const, seconds: 4 })) };
    const tracks = { done: 3, total: 12, preparing: ["dist-keys", "blip"] };
    const { rerender } = render(<ProjectOpeningOverlay name="Breaking the Habit" phase="switch" progress={starting} tracks={tracks} onSkip={skip} />);

    const progress = screen.getByTestId("project-opening-progress");

    expect(progress).toHaveTextContent("1 of 3 plugins");
    expect(progress).toHaveTextContent("8 s");
    expect(screen.getByRole("status")).not.toHaveTextContent("Surge XT");
    expect(screen.getByRole("status")).not.toHaveTextContent("dist-keys");

    rerender(<ProjectOpeningOverlay name="Breaking the Habit" phase="switch" progress={{ ...starting, ready: 3, starting: [] }} tracks={tracks} onSkip={skip} />);
    expect(screen.getByRole("status")).toHaveTextContent("Preparing tracks so the song plays smoothly");
    expect(progress).toHaveTextContent("3 of 12 tracks");

    fireEvent.click(screen.getByRole("button", { name: "Play live meanwhile" }));
    expect(skip).toHaveBeenCalledTimes(1);
  });
});
