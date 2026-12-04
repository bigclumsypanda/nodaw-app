// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import type { PreferencesService } from "@/Application/Preferences/Interfaces/PreferencesService";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { WELCOME_TOUR_VERSION } from "@/Views/Models/App/Config/WelcomeTourConfig";
import { PreferencesProvider } from "@/Views/Providers/Preferences/preferences-provider";
import { ThemeProvider } from "@/Views/Providers/Theme/theme-provider";
import { useWelcomeTour } from "@/Views/Providers/WelcomeTour/welcome-tour-context";
import { WelcomeTourProvider } from "@/Views/Providers/WelcomeTour/WelcomeTourProvider";

function TourProbe()
{
  const tour = useWelcomeTour();

  return (
    <button data-holding={String(tour?.holding)} data-testid="tour-probe" type="button" onClick={tour?.open}>
      tour
    </button>
  );
}

function renderTour(preferences: PreferencesService): () => void
{
  const { unmount } = render(
    <PreferencesProvider preferences={preferences}>
      <ThemeProvider preferences={preferences} initialMode="light">
        <WelcomeTourProvider>
          <TourProbe />
        </WelcomeTourProvider>
      </ThemeProvider>
    </PreferencesProvider>,
  );

  return unmount;
}

describe("WelcomeTourProvider", () => {
  it("greets a first start once, remembers it was seen, and opens again on request", async () => {
    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    const unmount = renderTour(preferences);

    expect(await screen.findByTestId("welcome-tour")).toBeInTheDocument();
    expect(screen.getByTestId("tour-probe")).toHaveAttribute("data-holding", "true");
    fireEvent.click(screen.getByTestId("welcome-tour-skip"));
    await waitFor(async () => expect((await preferences.getOnboarding()).welcomeTour).toBe(WELCOME_TOUR_VERSION));
    await waitFor(() => expect(screen.getByTestId("tour-probe")).toHaveAttribute("data-holding", "false"));
    unmount();

    renderTour(preferences);
    await waitFor(() => expect(screen.getByTestId("tour-probe")).toHaveAttribute("data-holding", "false"));
    expect(screen.queryByTestId("welcome-tour")).toBeNull();

    act(() => screen.getByTestId("tour-probe").click());
    expect(await screen.findByTestId("welcome-tour")).toBeInTheDocument();
  });

  it("stays closed when the preferences cannot be read", async () => {
    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    bridge.failWith = new Error("database is locked");
    renderTour(preferences);

    await waitFor(() => expect(screen.getByTestId("tour-probe")).toHaveAttribute("data-holding", "false"));
    expect(screen.queryByTestId("welcome-tour")).toBeNull();
  });
});
