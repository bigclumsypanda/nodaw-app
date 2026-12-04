import type { PluginArticulationMap } from "@/Domain/Project/Types/PluginArticulationMap";
import type { ProjectPluginPresetOrigin } from "@/Domain/Project/Types/ProjectPluginSound";

export interface PluginSoundDraft
{
  readonly slug: string;
  readonly name: string;
  readonly pluginId: string;
  readonly origin: ProjectPluginPresetOrigin | null;
  readonly params: Readonly<Record<string, number>>;
  readonly texts?: Readonly<Record<string, string>>;
  readonly articulations?: PluginArticulationMap | null;
}
