import { describe, expect, it } from "vitest";

import { DatabaseServiceFactory } from "@/Application/Persistence/Database/DatabaseServiceFactory";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { MockNativeBridge } from "@/Infrastructure/Native/Mock/Models/MockNativeBridge";
import { TONE_SCAN } from "@test/PluginIndexFixtures";

describe("PluginIndexRepository", () => {
  it("stores the scanned index and its measurements and loads them back", async () => {
    const persistence = DatabaseServiceFactory.create(new MockNativeBridge());

    await persistence.init();

    const index = new PluginIndex();
    const descriptors = { lufs: -18, centroidHz: 900, attackMs: 5, sustainDb: -20, width: 0.1, noisiness: 0.02, crestDb: 12 };

    await index.refresh({ pluginScanReports: () => Promise.resolve([TONE_SCAN]) }, persistence.pluginIndex);
    await index.measured("plugin/test-tone/loud", descriptors, persistence.pluginIndex);

    const effect = { levelDb: -2, brightnessOctaves: -0.2, compressionDb: 6, crestDb: 1, width: 0, harmonicsDb: 28, tailDb: 0 };

    await index.measuredEffect("plugin/test-tone/quiet", effect, persistence.pluginIndex);
    await index.refresh({ pluginScanReports: () => Promise.resolve([TONE_SCAN]) }, persistence.pluginIndex);

    const restored = new PluginIndex();

    await restored.load(persistence.pluginIndex);

    expect(restored.allPlugins()).toEqual(index.allPlugins());
    expect(restored.preset("plugin/test-tone/loud")?.descriptors).toEqual(descriptors);
    expect(restored.preset("plugin/test-tone/quiet")?.effect).toEqual(effect);
    expect(restored.preset("plugin/test-tone/quiet")).toEqual(index.preset("plugin/test-tone/quiet"));

    const failure = { pluginVersion: "1.0.0", reason: "plugin crashed or stopped responding", at: "2026-10-14T00:00:00.000Z" };

    await index.measureFailed("plugin/test-tone/quiet", failure, persistence.pluginIndex);
    await index.refresh({ pluginScanReports: () => Promise.resolve([TONE_SCAN]) }, persistence.pluginIndex);
    await restored.load(persistence.pluginIndex);

    expect(restored.preset("plugin/test-tone/quiet")?.failure).toEqual(failure);

    await restored.measureAgain(["plugin/test-tone/quiet"], [], persistence.pluginIndex);
    await restored.load(persistence.pluginIndex);

    expect(restored.preset("plugin/test-tone/quiet")?.failure).toBeUndefined();

    await persistence.close();
  });

  it("drops a delayed measurement once a rescan stored an edited file's row first", async () => {
    const persistence = DatabaseServiceFactory.create(new MockNativeBridge());

    await persistence.init();

    const index = new PluginIndex();
    const id = "plugin/test-tone/loud";
    const descriptors = { lufs: -18, centroidHz: 900, attackMs: 5, sustainDb: -20, width: 0.1, noisiness: 0.02, crestDb: 12 };
    const stamped = (fileStamp: string) => ({ ...TONE_SCAN, presets: TONE_SCAN.presets.map((preset) => ({ ...preset, fileStamp })) });

    await index.refresh({ pluginScanReports: () => Promise.resolve([stamped("100:1")]) }, persistence.pluginIndex);

    const measuredAs = index.preset(id)!;

    await index.refresh({ pluginScanReports: () => Promise.resolve([stamped("120:2")]) }, persistence.pluginIndex);
    await persistence.pluginIndex.saveDescriptors(id, descriptors, measuredAs);
    await persistence.pluginIndex.saveFailure(id, { pluginVersion: "1.0.0", presetStamp: "100:1", reason: "crashed or stopped responding", at: "2026-10-14T00:00:00.000Z" }, measuredAs);

    const restored = new PluginIndex();

    await restored.load(persistence.pluginIndex);

    expect(restored.preset(id)).toMatchObject({ fileStamp: "120:2", descriptors: null });
    expect(restored.preset(id)?.failure).toBeUndefined();

    await persistence.pluginIndex.saveDescriptors(id, descriptors, index.preset(id));
    await restored.load(persistence.pluginIndex);
    expect(restored.preset(id)?.descriptors).toEqual(descriptors);

    await persistence.close();
  });
});
