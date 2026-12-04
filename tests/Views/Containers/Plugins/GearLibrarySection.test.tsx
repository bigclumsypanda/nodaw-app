import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { GearAssigner } from "@/Application/Gear/Models/GearAssigner";
import { GearLibrary } from "@/Application/Gear/Models/GearLibrary";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { GearLibrarySection } from "@/Views/Containers/Plugins/GearLibrarySection";
import { GearContext } from "@/Views/Providers/Gear/gear-context";
import { FakeGearLibraryPort } from "@test/Fakes/FakeGearLibraryPort";
import { memoryPreferenceRepository } from "@test/Fakes/FakeMcpServerController";
import { gearEntry } from "@test/Fakes/GearEntryFixture";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

describe("GearLibrarySection", () => {
  it("shows the library folders and what they hold, and adds a folder the user picks", async () => {
    const port = new FakeGearLibraryPort({
      "/docs/NoDAW/Amps": [gearEntry("amp", "/docs/NoDAW/Amps/Plexi.nam"), gearEntry("cab", "/docs/NoDAW/Amps/V30.wav")],
      "/music/irs": [gearEntry("cab", "/music/irs/Greenback.wav")],
    });

    const library = new GearLibrary(port, PreferencesServiceFactory.create(memoryPreferenceRepository()), () => []);
    const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());

    await library.start();

    render(
      <GearContext.Provider value={{ library, assigner: new GearAssigner(files, (item) => library.bytes(item)) }}>
        <GearLibrarySection />
      </GearContext.Provider>,
    );

    expect(screen.getByText("/docs/NoDAW/Amps")).toBeTruthy();
    expect(screen.getByTestId("gear-counts").textContent).toBe("1 captures, 1 cabinet IRs");

    port.folder = "/music/irs";

    await act(async () => {
      fireEvent.click(screen.getByTestId("gear-add-folder"));
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId("gear-counts").textContent).toBe("1 captures, 2 cabinet IRs"));
    expect(screen.getAllByTestId("gear-user-folder")).toHaveLength(1);
  });
});
