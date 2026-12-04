import type { PluginSoundDetails } from "@/Application/Plugins/Interfaces/PluginSoundDetails";
import type { PluginToolServices } from "@/Application/Plugins/Interfaces/PluginToolServices";
import { PluginKindFit } from "@/Application/Plugins/Models/PluginKindFit";
import { PluginLibraryAssigner } from "@/Application/Plugins/Models/PluginLibraryAssigner";
import type { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginPresetMatch } from "../Interfaces/PluginPresetMatch";

export class PluginLibraryMatches
{
  static search(services: PluginToolServices, query: { readonly text: string; readonly role: string | null }): { readonly match: PluginPresetMatch; readonly pluginId: string }[]
  {
    const role = query.text.trim() === "" ? query.role : null;

    return services.library
      .search(query.text)
      .filter((sound) => services.index.usable(sound.pluginId))
      .filter((sound) => role === null || PluginKindFit.roles(services.index.profile(sound.pluginId).kinds).includes(role))
      .map((sound) => ({
        pluginId: sound.pluginId,
        match: {
          id: `${PluginLibraryAssigner.PREFIX}${sound.id}`,
          source: "plugin" as const,
          tier: "prepared" as const,
          plugin: sound.pluginName,
          kind: services.index.plugin(sound.pluginId)?.kind ?? "other",
          role: null,
          category: "library",
          tags: ["library", ...(sound.articulations === null ? [] : ["articulations"])],
          description: sound.description === "" ? sound.name : sound.description,
          ...(sound.articulations === null ? {} : { articulations: Object.keys(sound.articulations.articulations) }),
          ...(sound.playableRange === undefined ? {} : { playableRange: sound.playableRange }),
          macros: sound.macros.map((macro) => ({ name: macro.name, target: `sound.param:${macro.param}` })),
          macrosChecked: false as const,
        },
      }));
  }

  static details(library: PluginSoundLibrary, reference: string): PluginSoundDetails
  {
    const entry = library.get(reference.slice(PluginLibraryAssigner.PREFIX.length));

    if (entry === undefined) {
      throw new Error(`\`${reference}\` is not in the sound library; call find_sounds with source=plugin.`);
    }

    return { id: reference, plugin: entry.pluginName, params: [], ...PluginLibraryMatches.articulations(entry.articulations) };
  }

  static articulations(map: ProjectPluginSound["articulations"]): Pick<PluginSoundDetails, "articulations" | "defaultArticulation">
  {
    return map === null ? {} : { articulations: Object.entries(map.articulations).map(([name, articulation]) => ({ name, title: articulation.title })), defaultArticulation: map.defaultName };
  }
}
