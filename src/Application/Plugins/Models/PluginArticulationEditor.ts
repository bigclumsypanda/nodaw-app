import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { ProjectFileService } from "@/Application/Projects/ProjectFiles/Models/ProjectFileService";
import { KeyswitchMapBuilder } from "@/Domain/Plugins/Models/KeyswitchMapBuilder";
import { PluginArticulationMapCodec } from "@/Domain/Plugins/Models/PluginArticulationMapCodec";
import { ReabankMapBuilder } from "@/Domain/Plugins/Models/ReabankMapBuilder";
import { ReabankParser } from "@/Domain/Plugins/Models/ReabankParser";
import type { ReabankBank } from "@/Domain/Plugins/Types/ReabankBank";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginCatalog } from "./PluginCatalog";
import type { PluginSoundLibrary } from "./PluginSoundLibrary";

export class PluginArticulationEditor
{
  private readonly host: Pick<PluginHostPort, "pluginKeyswitches">;
  private readonly catalog: PluginCatalog;
  private readonly library: PluginSoundLibrary;
  private readonly projectFiles: ProjectFileService;

  constructor(services: { readonly host: Pick<PluginHostPort, "pluginKeyswitches">; readonly catalog: PluginCatalog; readonly library: PluginSoundLibrary }, projectFiles: ProjectFileService)
  {
    this.host = services.host;
    this.catalog = services.catalog;
    this.library = services.library;
    this.projectFiles = projectFiles;
  }

  async fromPlugin(sound: ProjectPluginSound, track: string): Promise<{ readonly map: PluginArticulationMap; readonly unmatched: readonly string[] }>
  {
    const installed = this.catalog.installed().get(sound.pluginId);

    if (installed === undefined) {
      throw new Error(`Plugin ${sound.pluginId} is not installed.`);
    }

    const keyswitches = await this.host.pluginKeyswitches({
      pluginId: sound.pluginId,
      file: installed.file,
      stateRef: sound.stateSha256,
      origin: sound.stateSha256 === null ? sound.origin : null,
      params: sound.params,
    }, `track:${track}`);

    if (keyswitches.length === 0) {
      throw new Error("The plugin lists no keyswitches. Import a Reaticulate bank or add the articulations by hand.");
    }

    return KeyswitchMapBuilder.build(keyswitches);
  }

  static banks(text: string): readonly ReabankBank[]
  {
    return ReabankParser.parse(text);
  }

  static fromBank(bank: ReabankBank): ReturnType<typeof ReabankMapBuilder.build>
  {
    return ReabankMapBuilder.build(bank);
  }

  async save(sound: ProjectPluginSound, map: PluginArticulationMap | null, asDefault: boolean): Promise<void>
  {
    const project = this.projectFiles.get();
    const checked = map === null || Object.keys(map.articulations).length === 0 ? null : PluginArticulationMapCodec.decode(map);
    const changed = { ...sound, articulations: checked };

    this.projectFiles.update(
      { ...project, pluginSounds: project.pluginSounds.map((entry) => (entry.slug === sound.slug && entry.name === sound.name ? changed : entry)) },
      `plugin articulations ${sound.slug}/${sound.name}`,
      "plugin-sound",
    );

    if (asDefault) {
      await this.library.setDefaultMap(sound.pluginId, changed.articulations);
    }
  }
}
