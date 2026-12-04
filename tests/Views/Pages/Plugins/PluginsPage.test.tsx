import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SFIZZ_PLUGIN_ID } from "@/Application/Plugins/Config/SfizzConfig";
import { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { PresetFingerprinter } from "@/Application/Plugins/Models/PresetFingerprinter";
import { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import { DEFAULT_PLUGINS_PREFERENCE } from "@/Application/Preferences/Config/PluginsPreferenceConfig";
import type { PluginsPreference } from "@/Application/Preferences/Interfaces/PluginsPreference";
import { PluginsPage } from "@/Views/Pages/Plugins/PluginsPage";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { FakePluginInstall } from "@test/Fakes/FakePluginInstall";
import { TONE_SCAN } from "@test/PluginIndexFixtures";
import { SURGE_SCAN } from "@test/QualityPluginScans";

function fixture(host = new FakePluginHost(), measuringHost: Pick<PluginHostPort, "describePluginSound" | "describePluginEffect" | "cancelPluginMeasure"> | null = null)
{
  const stored: { value: PluginsPreference } = { value: DEFAULT_PLUGINS_PREFERENCE };

  const preferences = {
    getPlugins: () => Promise.resolve(stored.value),
    setPlugins: (next: PluginsPreference) => {
      stored.value = next;

      return Promise.resolve();
    },
  };

  const catalog = new PluginCatalog();
  const index = new PluginIndex();
  const measuring = measuringHost === null ? undefined : new PresetFingerprinter(index, measuringHost, null, 0);
  const manager = new PluginManager({ index, catalog, host, ...(measuring === undefined ? {} : { measuring }) }, preferences, null);
  const opened: string[] = [];

  const library = new PluginSoundLibrary(null, host);
  const install = new FakePluginInstall();
  const installer = new FreePluginInstaller(install, () => manager.refresh());

  install.entries = [
    {
      id: "page-lsp",
      name: "LSP Plugins",
      vendor: "LSP",
      version: "1.2.27",
      kind: "effect",
      about: "Mixing effects.",
      licence: "LGPL-3.0",
      licenceUrl: null,
      homepage: "https://lsp-plug.in",
      terms: "LSP's binary license applies.",
      bytes: 87_000_000,
      installed: null,
      compatible: true,
    },
  ];

  const sfizz = new SfizzSoundImporter({ index, host, library });

  render(<PluginsPage browser={{ openExternalUrl: (url) => Promise.resolve(void opened.push(url)) }} installer={installer} library={library} manager={manager} sfizz={sfizz} />);

  return { host, manager, catalog, stored, opened, library, measuring, install };
}

describe("PluginsPage", () => {
  it("shows the notice and an empty list until plugins are found, and links to free plugins", async () => {
    const { manager, stored, opened } = fixture();

    await act(() => manager.start());

    expect(screen.getByTestId("plugins-empty")).toBeInTheDocument();
    expect(screen.getByTestId("plugins-notice")).toHaveTextContent("does not check or vet");

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugins-notice-accept"));
      await Promise.resolve();
    });

    expect(stored.value.noticeAccepted).toBe(true);
    expect(screen.getByTestId("plugins-notice-accepted")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("plugins-recommended-airwindows"));
    expect(opened).toEqual(["https://github.com/baconpaul/airwin2rack"]);
  });

  it("installs a free plugin with terms only after they are accepted", async () => {
    const { manager, install } = fixture();

    await act(() => manager.start());
    fireEvent.click(await screen.findByTestId("plugins-free-install-page-lsp"));

    expect(screen.getByRole("alertdialog")).toHaveTextContent("LSP's binary license applies.");
    expect(install.calls).toEqual([]);

    fireEvent.click(screen.getByTestId("plugins-free-accept"));

    await waitFor(() => expect(screen.getByTestId("plugins-free-page-lsp")).toHaveTextContent("Starting"));
    expect(install.calls).toEqual(["install:page-lsp:true"]);

    await act(async () => {
      install.finish();
      await Promise.resolve();
    });

    await waitFor(() => expect(screen.getByTestId("plugins-free-page-lsp")).toHaveTextContent("Installed"));
  });

  it("shows scan progress while a scan runs, scans once more when asked meanwhile, then the plugins with their presets", async () => {
    const host = new FakePluginHost();

    host.pendingScans = true;
    host.reports = [TONE_SCAN];

    const { manager } = fixture(host);
    const started = manager.start();

    await waitFor(() => expect(screen.getByTestId("plugins-scanning")).toHaveTextContent("Scanning"));
    act(() => manager.progress(1, 3));

    expect(screen.getByTestId("plugins-scanning")).toHaveTextContent("Scanning 1 of 3");

    const queued = manager.refresh();

    await act(async () => {
      host.finishScan();
      await waitFor(() => expect(host.calls.filter((call) => call.startsWith("scan:"))).toHaveLength(2));
      host.finishScan();
      await Promise.all([started, queued]);
    });

    expect(screen.queryByTestId("plugins-scanning")).toBeNull();
    expect(screen.getByTestId("plugin-row-org.nodaw.test.tone")).toHaveTextContent("2 presets · 0 measured");
  });

  it("says which presets could not be measured and measures them again on request", async () => {
    const host = new FakePluginHost();
    let crashing = true;
    const descriptors = { lufs: -18, centroidHz: 900, attackMs: 5, sustainDb: -3, width: 0.1, noisiness: 0.02, crestDb: 10 };

    const measuringHost = {
      describePluginSound: () => (crashing ? Promise.reject(new Error("plugin org.nodaw.test.tone crashed or stopped responding")) : Promise.resolve(descriptors)),
      describePluginEffect: () => Promise.reject(new Error("no effect here")),
      cancelPluginMeasure: () => Promise.resolve(),
    };

    host.reports = [TONE_SCAN];

    const { manager, measuring } = fixture(host, measuringHost);

    await act(() => manager.start());

    await act(async () => {
      await measuring?.run();
    });

    expect(screen.getByTestId("plugin-presets-org.nodaw.test.tone")).toHaveTextContent("2 presets · 0 measured · 2 could not be measured");

    crashing = false;

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugin-remeasure-org.nodaw.test.tone"));
      await new Promise((resolve) => setTimeout(resolve, 20));
    });

    expect(screen.getByTestId("plugin-presets-org.nodaw.test.tone")).toHaveTextContent("2 presets · 2 measured");
    expect(screen.queryByTestId("plugin-remeasure-org.nodaw.test.tone")).toBeNull();
  });

  it("turns a plugin off for search and playback, and retries a blocked file", async () => {
    const host = new FakePluginHost();

    const blocked = {
      ...TONE_SCAN,
      path: "/plugins/broken.clap",
      presets: [],
      plugins: [{ ...TONE_SCAN.plugins[0]!, id: "org.example.broken", name: "Broken", error: "blocklisted: the plugin crashed while scanning" }],
    };

    const neverScanned = { path: "/plugins/damaged.clap", plugins: [], presets: [], error: "blocklisted: file too short" };

    host.reports = [TONE_SCAN, blocked, neverScanned];

    const { manager, catalog, stored } = fixture(host);

    await act(() => manager.start());

    expect(catalog.installed().has("org.nodaw.test.tone")).toBe(true);
    expect(screen.getByTestId("plugin-status-org.example.broken")).toHaveTextContent("Blocked");
    expect(screen.getByTestId("plugin-row-org.example.broken")).toHaveTextContent("the plugin crashed while scanning");
    expect(screen.getByTestId("plugin-row-file:damaged")).toHaveTextContent("damaged.clap");
    expect(screen.getByTestId("plugin-row-file:damaged")).toHaveTextContent("file too short");
    expect(screen.getByTestId("plugin-retry-file:damaged")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugin-enabled-org.nodaw.test.tone"));
      await Promise.resolve();
    });

    expect(stored.value.disabled).toEqual(["org.nodaw.test.tone"]);
    expect(catalog.installed().has("org.nodaw.test.tone")).toBe(false);
    expect(screen.getByTestId("plugin-status-org.nodaw.test.tone")).toHaveTextContent("Off");

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugin-retry-org.example.broken"));
      await Promise.resolve();
    });

    expect(host.calls).toContain("retry:/plugins/broken.clap");
    expect(host.calls.filter((call) => call.startsWith("scan:"))).toHaveLength(2);
  });

  it("marks a Windows plugin through yabridge, says what Wine and yabridge are for, and keeps how long a sampler may load", async () => {
    const host = new FakePluginHost();

    host.reports = [{ ...TONE_SCAN, bridge: "yabridge" }];

    const { manager, stored, opened } = fixture(host);

    await act(() => manager.start());

    expect(screen.getByTestId("plugin-bridged-org.nodaw.test.tone")).toHaveTextContent("Windows via yabridge");
    expect(screen.getByTestId("plugins-windows")).toHaveTextContent("You install Wine and yabridge yourself; NoDAW ships neither");
    expect(screen.getByTestId("plugins-windows-found")).toHaveTextContent("1 Windows plugin found");
    expect(screen.getByTestId("plugin-settle-org.nodaw.test.tone-auto")).toHaveAttribute("data-state", "on");

    fireEvent.click(screen.getByTestId("plugins-windows-yabridge"));
    expect(opened).toEqual(["https://github.com/robbert-vdh/yabridge"]);

    await act(() => manager.setSettle("org.nodaw.test.tone", 120));

    expect(stored.value.settle).toEqual({ "org.nodaw.test.tone": 120 });
    expect(host.calls.at(-1)).toBe('settle:{"org.nodaw.test.tone":120}');
    expect(screen.getByTestId("plugin-settle-org.nodaw.test.tone-120")).toHaveAttribute("data-state", "on");
    expect(screen.getByTestId("plugin-settle-org.nodaw.test.tone-120")).toHaveTextContent("2 min");

    await act(() => manager.setSettle("org.nodaw.test.tone", "auto"));

    expect(stored.value.settle).toEqual({});
  });

  it("shows what a plugin plays, takes the user's mark and turns kinds off by clicking them", async () => {
    const host = new FakePluginHost();

    host.reports = [SURGE_SCAN];

    const { manager, stored } = fixture(host);
    const id = "org.surge-synth-team.surge-xt";

    await act(() => manager.start());

    expect(screen.getByTestId(`plugin-product-${id}`)).toHaveTextContent("Recognized as Surge XT: Poly synth, Synth bass, Synth lead, Pad");
    expect(screen.getByTestId(`plugin-rating-${id}-none`)).toHaveAttribute("data-state", "on");
    expect(screen.getByTestId(`plugin-kind-${id}-piano`)).toHaveAttribute("data-state", "on");

    fireEvent.click(screen.getByTestId(`plugin-rating-${id}-pro`));
    fireEvent.click(screen.getByTestId(`plugin-kind-${id}-piano`));
    await act(() => Promise.resolve());

    expect(stored.value.quality).toEqual({ [id]: { quality: "pro", disabledKinds: ["piano"] } });
    expect(screen.getByTestId(`plugin-rating-${id}-pro`)).toHaveAttribute("data-state", "on");
    expect(screen.getByTestId(`plugin-kind-${id}-piano`)).toHaveAttribute("data-state", "off");

    fireEvent.click(screen.getByTestId(`plugin-kinds-all-${id}`));
    fireEvent.click(screen.getByTestId(`plugin-rating-${id}-pro`));
    await act(() => Promise.resolve());

    expect(stored.value.quality).toEqual({});
  });

  it("lists the user's plugin sound library and removes a sound once confirmed", async () => {
    const { library } = fixture();

    const sound = {
      slug: "tone",
      name: "warm",
      pluginId: "org.nodaw.test.tone",
      pluginVersion: "1.0.0",
      origin: null,
      params: {},
      stateSha256: "d".repeat(64),
      description: "warm keys",
      articulations: null,
    };

    await act(async () => {
      await library.save({ sound, pluginName: "Test Tone", name: "Warm Keys", description: "warm keys", macros: [] });
    });

    expect(screen.getByTestId("plugins-library-warm-keys")).toHaveTextContent("Warm Keys");

    fireEvent.click(screen.getByTestId("plugins-library-remove-warm-keys"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("plugins-library-remove-confirm"));
      await Promise.resolve();
    });

    expect(screen.getByTestId("plugins-library-empty")).toBeInTheDocument();
  });

  it("adds the SFZ instruments of a folder as sfizz sounds with their keyswitches", async () => {
    const host = new FakePluginHost();
    const { manager, library } = fixture(host);

    host.reports = [{
      path: "/home/me/.vst3/sfizz.vst3",
      plugins: [{ id: SFIZZ_PLUGIN_ID, format: "vst3", name: "sfizz", vendor: "SFZTools", version: "1.2.3", features: ["instrument"], kind: "instrument", error: null, params: [] }],
      presets: [],
    }];

    host.sfzSounds = {
      library: "Growl Bass",
      sounds: [{
        name: "DI Bass",
        file: "/libraries/Growl Bass/Programs/DI Bass.sfz",
        role: "bass",
        tags: ["user", "bass", "di"],
        volumeDb: 6,
        keyswitches: [{ key: 24, title: "Finger" }, { key: 25, title: "Pizz" }],
        defaultKeyswitch: 25,
        stateSha256: "e".repeat(64),
      }],
      notes: ["Loops.sfz: left out (the SFZ plays no samples)"],
    };

    await act(() => manager.start());

    fireEvent.click(screen.getByTestId("plugins-library-sfz-folder"));

    await waitFor(() => expect(screen.getByTestId("plugins-library-sfz-result")).toHaveTextContent("Added 1 sfizz sound"));
    expect(screen.getByTestId("plugins-library-sfz-result")).toHaveTextContent("Finger");
    expect(screen.getByTestId("plugins-library-sfz-result")).toHaveTextContent("Loops.sfz");

    const [saved] = library.all();

    expect(saved).toMatchObject({ name: "DI Bass", pluginId: SFIZZ_PLUGIN_ID, stateSha256: "e".repeat(64), description: 'bass, di. SFZ instrument "DI Bass" from Growl Bass, played by sfizz.' });
    expect(saved?.articulations).toMatchObject({ source: "sfz", defaultName: "pizzicato", articulations: { pizzicato: { outputs: [{ type: "note", key: 25 }] } } });
    expect(host.calls).toContain("addSfz:/picked/Growl Bass");
  });
});
