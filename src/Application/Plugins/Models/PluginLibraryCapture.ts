import type { PluginHostPort } from "@/Application/Ports/Interfaces/PluginHostPort";
import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginEditorTarget } from "../Interfaces/PluginEditorTarget";
import type { PluginLibraryMacro } from "../Interfaces/PluginLibraryMacro";
import type { PluginLibrarySound } from "../Interfaces/PluginLibrarySound";
import type { PluginArticulationEditor } from "./PluginArticulationEditor";
import { PluginEditorSessions } from "./PluginEditorSessions";
import type { PluginSoundLibrary } from "./PluginSoundLibrary";

export class PluginLibraryCapture
{
  private readonly host: Pick<PluginHostPort, "snapshotPluginLive">;
  private readonly articulations: Pick<PluginArticulationEditor, "fromPlugin">;
  private readonly library: PluginSoundLibrary;

  constructor(services: { readonly host: Pick<PluginHostPort, "snapshotPluginLive">; readonly articulations: Pick<PluginArticulationEditor, "fromPlugin">; readonly library: PluginSoundLibrary })
  {
    this.host = services.host;
    this.articulations = services.articulations;
    this.library = services.library;
  }

  suggestName(pluginName: string): string
  {
    const taken = new Set(this.library.all().map((sound) => sound.name.toLowerCase()));
    let number = 1;

    while (taken.has(`${pluginName} ${number}`.toLowerCase())) {
      number += 1;
    }

    return `${pluginName} ${number}`;
  }

  async save(input: {
    readonly target: PluginEditorTarget;
    readonly sound: ProjectPluginSound;
    readonly pluginName: string;
    readonly name: string;
    readonly description: string;
    readonly macros: readonly PluginLibraryMacro[];
  }): Promise<PluginLibrarySound>
  {
    const snapshot = await this.host.snapshotPluginLive(PluginEditorSessions.node(input.target));
    const params = snapshot.stateSha256 === null ? Object.fromEntries(snapshot.params.map((param) => [String(param.id), param.value])) : {};
    const captured: ProjectPluginSound = { ...input.sound, params, stateSha256: snapshot.stateSha256, origin: snapshot.stateSha256 === null ? input.sound.origin : null };
    const articulations = input.target.target === "sound" ? await this.keyswitchMap(captured, input.target.track) : null;

    return this.library.save({
      sound: { ...captured, articulations: articulations ?? input.sound.articulations },
      pluginName: input.pluginName,
      name: input.name,
      description: input.description,
      macros: input.macros,
    });
  }

  private async keyswitchMap(sound: ProjectPluginSound, track: string): Promise<PluginArticulationMap | null>
  {
    const proposed = await this.articulations.fromPlugin(sound, track).catch(() => null);

    return proposed === null || Object.keys(proposed.map.articulations).length === 0 ? null : proposed.map;
  }
}
