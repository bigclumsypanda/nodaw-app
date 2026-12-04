// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AssistantActivityLog } from "@/Application/AssistantFiles/Models/AssistantActivityLog";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { AssistantFilesSection } from "@/Views/Containers/Settings/AssistantFilesSection";
import { AssistantFilesContext } from "@/Views/Providers/AssistantFiles/assistant-files-context";
import { I18nInitializer } from "@/Views/Translations";
import { FakeAssistantFileServices } from "@test/Fakes/FakeAssistantFileServices";

describe("AssistantFilesSection", () => {
  it("names the libraries and exports folders, switches the file actions and shows the project's actions", async () => {
    await I18nInitializer.apply("en");

    const bridge = new MockNativeBridge();
    const persistence = DatabaseServiceFactory.create(bridge);

    await persistence.init();

    const preferences = PreferencesServiceFactory.create(persistence.preferences);
    const activity = new AssistantActivityLog(persistence.assistantActivity);
    const services = { ...new FakeAssistantFileServices(), studio: bridge, activity };

    await activity.record("p1", "libraries", "Imported library Strings from /home/user/Documents/NoDAW/Libraries/Strings");

    render(
      <AssistantFilesContext.Provider value={{ services, projectId: "p1" }}>
        <AssistantFilesSection preferences={preferences} />
      </AssistantFilesContext.Provider>,
    );

    expect(await screen.findByTestId("settings-assistant-location-libraries")).toHaveTextContent("/home/user/Documents/NoDAW/Libraries");
    expect(screen.getByTestId("settings-assistant-location-exports")).toHaveTextContent("/home/user/Music/NoDAW");
    expect(screen.getByText("1 recent action in this project")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("switch", { name: "Let the assistant act on files" }));
    await waitFor(async () => expect((await preferences.getAssistantFiles()).enabled).toBe(false));
  });
});
