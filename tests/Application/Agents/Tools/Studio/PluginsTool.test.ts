import { describe, expect, it, vi } from "vitest";

import type { MusicToolSetDependencies } from "@/Application/Agents/Interfaces/MusicToolSetDependencies";
import { AgentToolSetFactory } from "@/Application/Agents/Tools/AgentToolSetFactory";
import type { NoDawToolOutcome } from "@/Application/Agents/Types/NoDawToolOutcome";
import { SFIZZ_PLUGIN_ID } from "@/Application/Plugins/Config/SfizzConfig";
import { FreePluginInstaller } from "@/Application/Plugins/Models/FreePluginInstaller";
import { PluginCatalog } from "@/Application/Plugins/Models/PluginCatalog";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginManager } from "@/Application/Plugins/Models/PluginManager";
import { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import { SfizzSoundImporter } from "@/Application/Plugins/Models/SfizzSoundImporter";
import type { FreePluginEntry } from "@/Application/Ports/Interfaces/FreePluginEntry";
import { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { FakeAssistantFileServices } from "@test/Fakes/FakeAssistantFileServices";
import { FakePluginHost } from "@test/Fakes/FakePluginHost";
import { FakePluginInstall } from "@test/Fakes/FakePluginInstall";
import { InMemoryProjectFilePort } from "@test/Fakes/InMemoryProjectFilePort";
import { InMemoryProjectRecoveryPort } from "@test/Fakes/InMemoryProjectRecoveryPort";

const PLUGINS = "/home/user/Plugins";

const ENTRY: FreePluginEntry = {
  id: "tool-surge",
  name: "Surge XT",
  vendor: "Surge Synth Team",
  version: "1.3.4",
  kind: "instrument",
  about: "Hybrid synthesizer",
  licence: "GPL-3.0",
  licenceUrl: null,
  homepage: "https://surge-synthesizer.github.io",
  bytes: 1,
  installed: null,
  compatible: true,
};

function fixture()
{
  const files = new ProjectFileService(new InMemoryProjectFilePort(), new InMemoryProjectRecoveryPort());
  const host = new FakePluginHost();
  const index = new PluginIndex();
  const catalog = new PluginCatalog();
  const manager = new PluginManager({ index, catalog, host }, null, null);
  const install = new FakePluginInstall();
  const installer = new FreePluginInstaller(install, () => manager.refresh());
  const services = new FakeAssistantFileServices();
  const library = new PluginSoundLibrary(null, host);

  files.createProject("Plugins");
  install.entries = [ENTRY, { ...ENTRY, id: "tool-lsp", name: "LSP", kind: "effect", terms: "EULA" }];

  const dependencies: MusicToolSetDependencies = {
    projectFiles: files,
    assistantFiles: services,
    plugins: { index, catalog, host, library, manager, installer, sfizz: new SfizzSoundImporter({ index, host, library }) },
  };

  return { dependencies, host, install, services, manager, library };
}

async function call(dependencies: MusicToolSetDependencies, input: Record<string, unknown>): Promise<NoDawToolOutcome>
{
  const tool = AgentToolSetFactory.createForMcp(dependencies).find((entry) => entry.name === "plugins");

  if (tool === undefined) {
    throw new Error("no plugins tool");
  }

  return tool.handle(input, { contextKey: "test", isCurrent: () => true });
}

describe("plugins tool", () => {
  it("adds any plugin folder the agent names", async () => {
    const { dependencies, services } = fixture();

    const added = await call(dependencies, { action: "add_folder", path: `${PLUGINS}/Vendor` });

    expect(added.ok && added.data).toMatchObject({ userFolders: [`${PLUGINS}/Vendor`] });
    expect(services.recorded).toEqual([`Added ${PLUGINS}/Vendor to the plugin folders`]);
  });

  it("makes the SFZ instruments of a folder sounds of the sfizz plugin", async () => {
    const { dependencies, host, manager, library } = fixture();

    host.reports = [{
      path: "/home/user/.vst3/sfizz.vst3",
      plugins: [{ id: SFIZZ_PLUGIN_ID, format: "vst3", name: "sfizz", vendor: "SFZTools", version: "1.2.3", features: ["instrument"], kind: "instrument", error: null, params: [] }],
      presets: [],
    }];

    host.sfzSounds = {
      library: "Grand",
      sounds: [{
        name: "Grand Piano",
        file: "/home/user/Libraries/Grand/Grand.sfz",
        role: "keys",
        tags: ["user", "piano"],
        volumeDb: 0,
        keyswitches: [{ key: 36, title: "Sustain" }, { key: 37, title: "Staccato" }],
        defaultKeyswitch: 36,
        controls: [{ cc: 70, title: "Muting" }, { cc: 7, title: "Volume" }],
        stateSha256: "a".repeat(64),
      }],
      notes: [],
    };

    await manager.start();

    const added = await call(dependencies, { action: "add_sfz", path: "/home/user/Libraries/Grand" });
    const [saved] = library.all();

    expect(added.ok && added.data).toMatchObject({ sounds: [{ id: `plugin-library/${saved?.id ?? ""}`, name: "Grand Piano" }] });
    expect(host.calls).toContain("addSfz:assistant:/home/user/Libraries/Grand");

    const key = (note: number) => ({ type: "note", key: note, velocity: 100, channel: 0, hold: false });
    const muting = (value: number) => ({ type: "cc", controller: 70, value, channel: 0 });

    expect(Object.fromEntries(Object.entries(saved?.articulations?.articulations ?? {}).map(([name, articulation]) => [name, articulation.outputs]))).toEqual({
      "sustain": [key(36), muting(0)],
      "staccato": [key(37), muting(0)],
      "palm-mute": [key(36), muting(127)],
    });

    expect(saved?.articulations?.defaultName).toBe("sustain");
  });

  it("lists and installs free plugins, leaving plugins with terms to the user", async () => {
    const { dependencies, install } = fixture();

    const listed = await call(dependencies, { action: "list" });

    expect(listed.ok && listed.data).toMatchObject({ free: [{ id: "tool-surge", installed: null }, { id: "tool-lsp", terms: true }] });

    const withTerms = await call(dependencies, { action: "install", id: "tool-lsp" });

    expect(withTerms.ok ? "" : withTerms.error).toContain("Plugins page");

    const installing = call(dependencies, { action: "install", id: "tool-surge" });

    await vi.waitFor(() => expect(install.calls).toEqual(["install:tool-surge:false"]));
    install.finish();

    const installed = await installing;

    expect(installed.ok && installed.summary).toContain("Installed Surge XT 1.3.4");
  });
});
