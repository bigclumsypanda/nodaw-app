import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";

import type { PluginLibrarySound } from "./PluginLibrarySound";

export interface PluginLibraryRepositoryLike
{
  load(): Promise<{ readonly sounds: readonly PluginLibrarySound[]; readonly maps: ReadonlyMap<string, PluginArticulationMap> }>;
  put(sound: PluginLibrarySound): Promise<void>;
  remove(id: string): Promise<void>;
  stateHashes(): Promise<readonly string[]>;
  putMap(pluginId: string, map: PluginArticulationMap | null): Promise<void>;
}
