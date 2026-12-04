import { describe, expect, it } from "vitest";

import { PluginLibraryCapture } from "@/Application/Plugins/Models/PluginLibraryCapture";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { WARM_TONE } from "@test/PluginFixtures";

const LEGATO: PluginArticulationMap = {
  articulations: { legato: { title: "Legato", outputs: [{ type: "note", key: 24, velocity: 100, channel: 0, hold: false }] } },
  defaultName: "legato",
  source: "vst3",
};

describe("PluginLibraryCapture", () => {
  it("keeps one sound after another from the running plugin, with its keyswitches, and leaves the project alone", async () => {
    const host = new FakePluginHost();
    const library = new PluginSoundLibrary(null, host);
    const asked: ProjectPluginSound[] = [];

    const articulations = {
      fromPlugin: (sound: ProjectPluginSound) => {
        asked.push(sound);

        return asked.length === 1 ? Promise.resolve({ map: LEGATO, unmatched: [] }) : Promise.reject(new Error("no keyswitches"));
      },
    };

    const capture = new PluginLibraryCapture({ host, articulations, library });
    const target = { track: "strings", target: "sound" } as const;

    host.snapshots = [{ stateSha256: "a".repeat(64), params: [{ id: 1, value: 0.5 }] }, { stateSha256: "b".repeat(64), params: [] }];

    expect(capture.suggestName("Kontakt")).toBe("Kontakt 1");

    const first = await capture.save({ target, sound: WARM_TONE, pluginName: "Kontakt", name: "Kontakt 1", description: "Spitfire strings", macros: [] });

    expect(capture.suggestName("Kontakt")).toBe("Kontakt 2");

    const second = await capture.save({ target, sound: WARM_TONE, pluginName: "Kontakt", name: "Solo Cello", description: "", macros: [] });

    expect(first).toMatchObject({ name: "Kontakt 1", stateSha256: "a".repeat(64), params: {}, origin: null, articulations: LEGATO });
    expect(second).toMatchObject({ name: "Solo Cello", stateSha256: "b".repeat(64), articulations: WARM_TONE.articulations });
    expect(asked[0]?.stateSha256).toBe("a".repeat(64));
    expect(host.calls.filter((call) => call.startsWith("snapshot:"))).toEqual(["snapshot:track:strings", "snapshot:track:strings"]);
    expect(host.calls.some((call) => call.startsWith("capture:"))).toBe(false);
  });
});
