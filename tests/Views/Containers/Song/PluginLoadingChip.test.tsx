import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { PluginServices } from "@/Application/Plugins/Interfaces/PluginServices";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import { PluginTelemetryStore } from "@/Application/Plugins/Models/PluginTelemetryStore";
import { PluginLoadingChip } from "@/Views/Containers/Song/PluginLoadingChip";
import { PluginsContext } from "@/Views/Providers/Plugins/plugins-context";
import { TONE_SCAN } from "@test/PluginIndexFixtures";

describe("PluginLoadingChip", () => {
  it("names the plugin loading its samples and goes once it is ready", () => {
    const telemetry = new PluginTelemetryStore();
    const index = new PluginIndex();
    const built = PluginIndexBuilder.build([TONE_SCAN]);
    const line = { instance: 1, pluginId: TONE_SCAN.plugins[0]!.id, node: "track:keys", misses: 0, crashed: false, cpuPercent: 0, warning: null, loading: true };

    index.replace(built.plugins, built.presets);

    render(
      <PluginsContext.Provider value={{ services: { telemetry, index } as unknown as PluginServices, openPage: () => undefined, browser: { openExternalUrl: () => Promise.resolve() } }}>
        <PluginLoadingChip />
      </PluginsContext.Provider>,
    );

    expect(screen.queryByTestId("plugin-loading")).toBeNull();

    act(() => telemetry.update([line]));
    expect(screen.getByTestId("plugin-loading")).toHaveTextContent(`Loading samples in ${TONE_SCAN.plugins[0]!.name}…`);

    act(() => telemetry.update([{ ...line, loading: false }]));
    expect(screen.queryByTestId("plugin-loading")).toBeNull();
  });
});
