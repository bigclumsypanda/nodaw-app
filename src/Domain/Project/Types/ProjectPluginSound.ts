import type { PluginArticulationMap } from "./PluginArticulationMap";
import type { PluginExpressionControl } from "./PluginExpressionControl";

export interface ProjectPluginPresetOrigin
{
  readonly file: string | null;
  readonly key: string | null;
}

export interface ProjectPluginSound
{
  readonly slug: string;
  readonly name: string;
  readonly pluginId: string;
  readonly pluginVersion: string;
  readonly origin: ProjectPluginPresetOrigin | null;
  readonly params: Readonly<Record<string, number>>;
  readonly stateSha256: string | null;
  readonly description: string;
  readonly articulations: PluginArticulationMap | null;
  readonly playableRange?: readonly [number, number];
  readonly expression?: PluginExpressionControl;
}
