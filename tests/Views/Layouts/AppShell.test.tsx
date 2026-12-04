// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HomeServiceFactory } from "@/Application/Home/Models/HomeServiceFactory";
import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { AppShell } from "@/Views/Layouts/AppShell";
import { AppInfoContext } from "@/Views/Providers/AppInfo/app-info-context";
import { ContentProvider } from "@/Views/Providers/Content/ContentProvider";
import { InterfaceScaleProvider } from "@/Views/Providers/InterfaceScale/interface-scale-provider";
import { NotificationsProvider } from "@/Views/Providers/Notifications/notifications-provider";
import { PersistenceContext } from "@/Views/Providers/Persistence/persistence-context";
import { PreferencesProvider } from "@/Views/Providers/Preferences/preferences-provider";
import { ThemeProvider } from "@/Views/Providers/Theme/theme-provider";
import { I18nInitializer } from "@/Views/Translations";

import { fakeMcpServices } from "@test/Fakes/FakeMcpServices";
import { fakePiAppRuntime } from "@test/Fakes/FakePiAppRuntime";

describe("AppShell Home surface", () => {
  it("renders Home with platform navigation", async () => {
    I18nInitializer.setup("en");
    const bridge = new MockNativeBridge({ files: {} });
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const homeService = HomeServiceFactory.create(bridge, persistence);
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    const { unmount } = render(
      <AppInfoContext.Provider
        value={{
          name: "NoDAW",
          version: "0.1.0",
          tauriVersion: "2.0.0",
          platform: "linux",
          arch: "x86_64",
        }}
      >
        <PersistenceContext.Provider value={{ persistence, state: persistence.state }}>
          <PreferencesProvider preferences={preferences}>
            <ThemeProvider preferences={preferences} initialMode="system">
              <InterfaceScaleProvider bridge={bridge} preferences={preferences} initialScale={1}>
                <NotificationsProvider>
                  <ContentProvider bridge={bridge}>
                    <AppShell
                      bridge={bridge}
                      homeService={homeService}
                      piRuntime={fakePiAppRuntime([])}
                      mcpServices={fakeMcpServices()}
                    />
                  </ContentProvider>
                </NotificationsProvider>
              </InterfaceScaleProvider>
            </ThemeProvider>
          </PreferencesProvider>
        </PersistenceContext.Provider>
      </AppInfoContext.Provider>,
    );

    await screen.findByTestId("home-screen");
    const titleBar = screen.getByText("NoDAW").closest("header");
    expect(titleBar?.querySelector('img[src="/logo.png"]')).not.toBeNull();
    const homeRail = within(screen.getByRole("navigation", { name: "Main navigation" }));

    fireEvent.click(homeRail.getByRole("button", { name: "AI providers" }));
    expect(await screen.findByTestId("providers-page")).toBeInTheDocument();
    fireEvent.click(homeRail.getByRole("button", { name: "Assistant library" }));
    expect(await screen.findByTestId("agent-library-page")).toBeInTheDocument();
    fireEvent.click(homeRail.getByRole("button", { name: "Home" }));
    await screen.findByTestId("home-screen");
    expect(screen.getByRole("button", { name: "Maximize" })).toBeInTheDocument();
    const themeButton = screen.getByRole("button", { name: "Switch to Dark theme" });
    fireEvent.click(themeButton);
    await waitFor(() => expect(screen.getByRole("button", { name: "Switch to Light theme" })).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: "About NoDAW" }));
    expect(await screen.findByTestId("about-dialog")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    fireEvent.click(screen.getByRole("button", { name: "Error log" }));
    expect(await screen.findByTestId("log-viewer-dialog")).toBeInTheDocument();

    unmount();
    homeService.dispose();
    await persistence.close();
  });

  it("opens project settings in the workspace without leaving a dirty project", async () => {
    I18nInitializer.setup("en");
    const bridge = new MockNativeBridge({ files: {} });
    const persistence = DatabaseServiceFactory.create(bridge);
    await persistence.init();
    const homeService = HomeServiceFactory.create(bridge, persistence);
    const preferences = PreferencesServiceFactory.create(persistence.preferences);

    const { unmount } = render(
      <AppInfoContext.Provider
        value={{
          name: "NoDAW",
          version: "0.1.0",
          tauriVersion: "2.0.0",
          platform: "linux",
          arch: "x86_64",
        }}
      >
        <PersistenceContext.Provider value={{ persistence, state: persistence.state }}>
          <PreferencesProvider preferences={preferences}>
            <ThemeProvider preferences={preferences} initialMode="system">
              <InterfaceScaleProvider bridge={bridge} preferences={preferences} initialScale={1}>
                <NotificationsProvider>
                  <ContentProvider bridge={bridge}>
                    <AppShell
                      bridge={bridge}
                      homeService={homeService}
                      piRuntime={fakePiAppRuntime([])}
                      mcpServices={fakeMcpServices()}
                    />
                  </ContentProvider>
                </NotificationsProvider>
              </InterfaceScaleProvider>
            </ThemeProvider>
          </PreferencesProvider>
        </PersistenceContext.Provider>
      </AppInfoContext.Provider>,
    );

    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "Song sketch" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    expect(await screen.findByTestId("song-workspace")).toBeInTheDocument();
    const project = homeService.projectFiles.get();
    expect(project.songs.map((song) => song.score)).toEqual([""]);
    expect(homeService.projectFiles.canonicalPath()).toBeNull();
    expect(screen.getByTestId("song-menu")).toHaveTextContent("Song 1");

    const navigation = within(screen.getByRole("navigation", { name: "Main navigation" }));
    const chat = screen.getByTestId("pack-chat-panel");

    fireEvent.click(navigation.getByRole("button", { name: "Songs" }));
    expect(await screen.findByTestId("songs-page")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("songs-new"));
    expect(await screen.findByTestId("song-row-s2")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("song-menu")).toHaveTextContent("Song 2");
    expect(homeService.projectFiles.activeSong().id).toBe("s2");

    fireEvent.click(navigation.getByRole("button", { name: "Assistant" }));
    expect(await screen.findByTestId("project-agent-panel")).toBeInTheDocument();
    expect(homeService.projectFiles.get().id).toBe(project.id);
    expect(screen.queryByRole("dialog", { name: /unsaved/i })).not.toBeInTheDocument();

    fireEvent.click(navigation.getByRole("button", { name: "Settings" }));
    expect(await screen.findByTestId("settings-panel")).toBeInTheDocument();
    expect(navigation.getByRole("button", { name: "Settings" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByTestId("pack-chat-panel")).toBe(chat);
    expect(screen.getByTestId("song-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("song-transport")).not.toBeVisible();

    fireEvent.click(navigation.getByRole("button", { name: "Song" }));
    expect(await screen.findByTestId("song-workspace")).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole("button", { name: "Project menu" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Close project" }));
    expect(await screen.findByTestId("home-screen")).toBeInTheDocument();
    expect(homeService.projectFiles.current()).toBeNull();

    unmount();
    homeService.dispose();
    await persistence.close();
  });
});
