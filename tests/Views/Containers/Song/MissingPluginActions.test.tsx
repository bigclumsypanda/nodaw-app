import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RenderPlanWarning } from "@/Application/Audio/Interfaces/RenderPlanWarning";
import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import { DEFAULT_PLUGINS_PREFERENCE } from "@/Application/Preferences/Config/PluginsPreferenceConfig";
import { MissingPluginActions } from "@/Views/Containers/Song/MissingPluginActions";
import { PluginsContext } from "@/Views/Providers/Plugins/plugins-context";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { TONE_PLUGIN } from "@test/PluginFixtures";
import { TONE_SCAN } from "@test/PluginIndexFixtures";

const WARNING: RenderPlanWarning = {
  kind: "soundSubstitution",
  track: "lead",
  requested: "plugin/tone/warm",
  resolved: "",
  reason: "missing-plugin",
  message: "track `lead`: plugin Test Tone is not installed",
  pluginId: TONE_PLUGIN.id,
};

async function renderWith(disabled: string[], reports = [TONE_SCAN])
{
  const host = new FakePluginHost();

  host.reports = reports;

  const preference = { ...DEFAULT_PLUGINS_PREFERENCE, disabled };
  const manager = new PluginManager({ index: new PluginIndex(), catalog: new PluginCatalog(), host }, { getPlugins: () => Promise.resolve(preference), setPlugins: () => Promise.resolve() }, null);
  const openPage = vi.fn();
  const onSelectTrack = vi.fn();

  await manager.start();

  render(
    <PluginsContext.Provider value={{ services: { manager } as unknown as PluginServices, openPage, browser: { openExternalUrl: () => Promise.resolve() } }}>
      <MissingPluginActions warnings={[WARNING]} onSelectTrack={onSelectTrack} />
    </PluginsContext.Provider>,
  );

  return { manager, openPage, onSelectTrack };
}

describe("MissingPluginActions", () => {
  it("turns a switched-off plugin back on", async () => {
    const { manager } = await renderWith([TONE_PLUGIN.id]);

    await act(async () => {
      fireEvent.click(screen.getByTestId(`missing-plugin-enable-${TONE_PLUGIN.id}`));
      await Promise.resolve();
    });

    expect(manager.snapshot().rows[0]?.status).toBe("ok");
  });

  it("sends a plugin that is not installed to the Plugins page, and offers to replace the track's sound", async () => {
    const { openPage, onSelectTrack } = await renderWith([], []);

    fireEvent.click(screen.getByTestId(`missing-plugin-locate-${TONE_PLUGIN.id}`));
    fireEvent.click(screen.getByTestId("missing-plugin-replace-lead"));

    expect(openPage).toHaveBeenCalledOnce();
    expect(onSelectTrack).toHaveBeenCalledWith("lead");
  });
});
