// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { PreferencesServiceFactory } from "@/Application/Preferences/Models/PreferencesServiceFactory";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { ContentPage } from "@/Views/Pages/Content/ContentPage";
import { ContentProvider } from "@/Views/Providers/Content/ContentProvider";
import { PreferencesProvider } from "@/Views/Providers/Preferences/preferences-provider";
import { I18nInitializer } from "@/Views/Translations";
import { contentIndexPackFixture } from "@test/Fakes/ContentIndexPackFixture";
import { renderWithNotifications } from "@test/render-with-notifications";

async function renderPage(bridge: MockNativeBridge)
{
  await I18nInitializer.apply("en");

  const persistence = DatabaseServiceFactory.create(bridge);

  await persistence.init();

  const preferences = PreferencesServiceFactory.create(persistence.preferences);

  renderWithNotifications(
    <PreferencesProvider preferences={preferences}>
      <ContentProvider bridge={bridge}>
        <ContentPage />
      </ContentProvider>
    </PreferencesProvider>,
  );

  return preferences;
}

describe("ContentPage", () => {
  it("offers the core packs once and installs an indexed pack from the Available tab", async () => {
    const bridge = new MockNativeBridge();

    bridge.mockContentIndex = { format: { id: "nodaw/content-index", version: 1 }, packs: [contentIndexPackFixture({ id: "gm-core", tier: "core" }), contentIndexPackFixture()] };
    await renderPage(bridge);

    expect(await screen.findByTestId("content-core-offer")).toHaveTextContent("1 packs");

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    await waitFor(() => expect(screen.queryByTestId("content-core-offer")).not.toBeInTheDocument());

    fireEvent.mouseDown(screen.getByTestId("content-tab-available"));
    fireEvent.click(await screen.findByTestId("content-install-indexed-sax"));

    await waitFor(() => expect(bridge.calls).toContain("download"));
    fireEvent.mouseDown(screen.getByTestId("content-tab-installed"));

    expect(await screen.findByTestId("content-installed-indexed-sax")).toHaveTextContent("Indexed Saxophones");
  });

  it("downloads a pack under a license exception only after its terms are accepted, and records them", async () => {
    const bridge = new MockNativeBridge();
    const acceptance = { summary: "Free below USD 1M annual revenue.", documents: [{ title: "Stability AI Community License", url: "https://stability.ai/community-license-agreement" }] };

    const generator = contentIndexPackFixture({
      id: "stable-audio-sfx",
      name: "Stable Audio 3 Small SFX",
      tier: "optional",
      instruments: [],
      models: [{ id: "stable-audio-sfx/small-sfx", name: "Small SFX", kind: "sfx-generator", description: "Text to SFX." }],
      acceptance,
    });

    bridge.mockContentIndex = { format: { id: "nodaw/content-index", version: 1 }, packs: [generator] };

    const preferences = await renderPage(bridge);

    fireEvent.mouseDown(await screen.findByTestId("content-tab-available"));
    fireEvent.click(await screen.findByTestId("content-install-stable-audio-sfx"));

    expect(await screen.findByTestId("content-terms-stable-audio-sfx")).toHaveTextContent("Free below USD 1M annual revenue.");
    expect(bridge.calls).not.toContain("download");

    fireEvent.click(screen.getByTestId("content-terms-accept-stable-audio-sfx"));

    await waitFor(() => expect(bridge.calls).toContain("download"));
    await waitFor(async () => expect((await preferences.getContent()).acceptedTerms["stable-audio-sfx"]).toBeDefined());
    expect((await preferences.getContent()).soundGeneration).toBe(true);
  });

  it("installs from a folder, verifies, and keeps offering and using as separate switches", async () => {
    const bridge = new MockNativeBridge();

    bridge.nextContentSource = "/downloads/folder-pack";

    const preferences = await renderPage(bridge);

    fireEvent.click(await screen.findByTestId("content-install-folder"));

    const card = await screen.findByTestId("content-installed-folder-pack");

    fireEvent.click(within(card).getByRole("button", { name: "Verify" }));
    expect(await screen.findByTestId("content-verify-folder-pack")).toHaveTextContent("All 0 files are intact");

    fireEvent.click(screen.getByTestId("content-offered-folder-pack"));
    await waitFor(async () => expect((await preferences.getContent()).notOffered).toEqual(["folder-pack"]));
    expect((await preferences.getContent()).disabled).toEqual([]);

    fireEvent.click(screen.getByTestId("content-enabled-folder-pack"));
    await waitFor(async () => expect((await preferences.getContent()).disabled).toEqual(["folder-pack"]));
  });

  it("keeps both choices when two switches change at once", async () => {
    const bridge = new MockNativeBridge();

    bridge.nextContentSource = "/downloads/quick-pack";

    const preferences = await renderPage(bridge);

    fireEvent.click(await screen.findByTestId("content-install-folder"));
    await screen.findByTestId("content-installed-quick-pack");

    fireEvent.click(screen.getByTestId("content-offered-quick-pack"));
    fireEvent.click(screen.getByTestId("content-enabled-quick-pack"));

    await waitFor(async () => expect(await preferences.getContent()).toMatchObject({ notOffered: ["quick-pack"], disabled: ["quick-pack"] }));
  });

  it("never starts a demo the user stopped while it was still loading", async () => {
    const started: string[] = [];
    let resolveDemo: (clip: string) => void = () => undefined;

    class SilentAudioContext
    {
      readonly destination = {};

      decodeAudioData(): Promise<object>
      {
        return Promise.resolve({});
      }

      createBufferSource(): object
      {
        return { buffer: null, onended: null, connect: () => undefined, start: () => started.push("start"), stop: () => undefined };
      }

      resume(): Promise<void>
      {
        return Promise.resolve();
      }

      close(): Promise<void>
      {
        return Promise.resolve();
      }
    }

    vi.stubGlobal("AudioContext", SilentAudioContext);

    const bridge = new MockNativeBridge();
    const demo = { url: "https://example.com/demo.wav", bytes: 44, sha256: "c".repeat(64) };

    bridge.mockContentIndex = { format: { id: "nodaw/content-index", version: 1 }, packs: [contentIndexPackFixture({ demo })] };
    bridge.demo = () => new Promise((resolve) => (resolveDemo = resolve));
    await renderPage(bridge);

    fireEvent.mouseDown(await screen.findByTestId("content-tab-available"));
    fireEvent.click(await screen.findByTestId("content-demo-indexed-sax"));
    fireEvent.click(screen.getByTestId("content-demo-indexed-sax"));
    resolveDemo("UklGRiQAAABXQVZF");

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(started).toEqual([]);
    expect(screen.getByTestId("content-demo-indexed-sax")).toHaveAccessibleName("Play demo");

    vi.unstubAllGlobals();
  });

  it("makes a user pack of a picked library and shows where it plays from", async () => {
    const bridge = new MockNativeBridge();

    bridge.nextContentSource = "/home/me/Libraries/Felt Piano";
    await renderPage(bridge);

    fireEvent.click(await screen.findByTestId("content-add-library-folder"));

    expect(await screen.findByTestId("content-library-result")).toHaveTextContent("Felt Piano: 1 instrument added.");
    expect(bridge.calls).toEqual(expect.arrayContaining(["pickLibrary", "addLibrary"]));
    expect(await screen.findByTestId("content-library-user-felt-piano")).toHaveTextContent("Plays from /home/me/Libraries/Felt Piano");
  });

  it("hides the shown instruments of a pack from suggestions and counts them on the pack", async () => {
    const bridge = new MockNativeBridge();

    bridge.nextContentSource = "/home/me/Libraries/Soft Strings";
    await renderPage(bridge);

    fireEvent.click(await screen.findByTestId("content-add-library-folder"));
    fireEvent.click(await screen.findByTestId("content-instruments-user-soft-strings"));
    fireEvent.click(screen.getByTestId("content-instruments-hide-user-soft-strings"));

    await waitFor(() => expect(screen.getByTestId("content-instruments-user-soft-strings")).toHaveTextContent("1 hidden"));
    expect(screen.getByTestId("content-overview")).toHaveTextContent("1 hidden from suggestions");
  });
});
