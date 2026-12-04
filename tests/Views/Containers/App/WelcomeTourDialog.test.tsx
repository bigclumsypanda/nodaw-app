// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { WelcomeTourDialog } from "@/Views/Containers/App/WelcomeTourDialog";
import { WELCOME_TOUR_SLIDES } from "@/Views/Models/App/Config/WelcomeTourConfig";
import { ThemeContext } from "@/Views/Providers/Theme/theme-context";

function renderTour(onClose = vi.fn()): typeof onClose
{
  render(
    <ThemeContext.Provider value={{ mode: "dark", resolvedTheme: "dark", setTheme: vi.fn() }}>
      <WelcomeTourDialog open onClose={onClose} />
    </ThemeContext.Provider>,
  );

  return onClose;
}

const current = (): string | null => screen.getAllByRole("button").find((button) => button.getAttribute("aria-current") === "step")?.getAttribute("aria-label") ?? null;

describe("WelcomeTourDialog", () => {
  it("switches step by step with the buttons, the arrow keys and the dots, then finishes", async () => {
    const onClose = renderTour();

    expect(current()).toBe("Step 1: Make music by describing it");
    expect(screen.getByTestId("welcome-tour-next")).toHaveTextContent("Next");

    fireEvent.click(screen.getByTestId("welcome-tour-next"));
    expect(current()).toBe("Step 2: Bring your own agent over MCP");
    expect(await screen.findByRole("img", { name: "Screenshot of NoDAW: Bring your own agent over MCP" })).toHaveAttribute("src", "/tour/mcp-dark.webp");
    expect(screen.queryByTestId("welcome-tour-slide-welcome")).toBeNull();

    fireEvent.keyDown(screen.getByTestId("welcome-tour"), { key: "ArrowRight" });
    expect(await screen.findByRole("img", { name: "Screenshot of NoDAW: Connect an AI model" })).toHaveAttribute("src", "/tour/providers-dark.webp");
    fireEvent.click(screen.getByTestId("welcome-tour-back"));
    await waitFor(() => expect(current()).toBe("Step 2: Bring your own agent over MCP"));

    fireEvent.click(screen.getByRole("button", { name: `Step ${WELCOME_TOUR_SLIDES.length}: Start your first project` }));
    await waitFor(() => expect(screen.getByTestId("welcome-tour-next")).toHaveTextContent("Get started"));
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("welcome-tour-next"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("skips in one click and keeps its keys from the song behind it", () => {
    const onClose = renderTour();
    const songKeys = vi.fn();

    window.addEventListener("keydown", songKeys);
    fireEvent.keyDown(screen.getByTestId("welcome-tour-next"), { key: " " });
    window.removeEventListener("keydown", songKeys);
    expect(songKeys).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("welcome-tour-skip"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
