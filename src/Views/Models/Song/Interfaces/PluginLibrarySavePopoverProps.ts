import type { PluginLibraryMacro } from "@/Application/Plugins/Interfaces/PluginLibraryMacro";
import type { PluginSoundLibrary } from "@/Application/Plugins/Models/PluginSoundLibrary";
import type { ProjectPluginSound } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginLibrarySavePopoverProps
{
  readonly library: PluginSoundLibrary;
  readonly sound: ProjectPluginSound;
  readonly pluginName: string;
  readonly macros: () => readonly PluginLibraryMacro[];
}
