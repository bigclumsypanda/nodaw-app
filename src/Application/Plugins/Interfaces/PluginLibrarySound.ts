import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginPresetOrigin } from "@/Domain/Project/Types/ProjectPluginSound";

import type { PluginLibraryMacro } from "./PluginLibraryMacro";

export interface PluginLibrarySound
{
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly pluginId: string;
  readonly pluginName: string;
  readonly pluginVersion: string;
  readonly origin: ProjectPluginPresetOrigin | null;
  readonly params: Readonly<Record<string, number>>;
  readonly stateSha256: string | null;
  readonly articulations: PluginArticulationMap | null;
  readonly playableRange?: readonly [number, number];
  readonly macros: readonly PluginLibraryMacro[];
  readonly source: string | null;
  readonly updatedAt: string;
}
