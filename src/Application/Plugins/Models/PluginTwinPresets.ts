import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { IndexedPreset } from "../Interfaces/IndexedPreset";
import { PluginIdentity } from "./PluginIdentity";
import { PresetOrigin } from "./PresetOrigin";

export class PluginTwinPresets
{
  static hosts(index: {
    allPresets(): readonly IndexedPreset[];
    plugin(id: string): IndexedPlugin | undefined;
    offered(id: string): boolean;
    usable(id: string): boolean;
  }): Map<string, string>
  {
    const hosts = new Map<string, string>();
    const twins = new Map<string, { readonly host: string; readonly names: Set<string> }>();

    for (const preset of index.allPresets()) {
      const plugin = index.plugin(preset.pluginId);

      if (plugin === undefined || !index.offered(plugin.id)) {
        continue;
      }

      hosts.set(preset.id, plugin.id);

      if (plugin.format !== "clap" || plugin.bridged) {
        continue;
      }

      const identity = PluginIdentity.of(plugin);
      const twin = twins.get(identity) ?? { host: plugin.id, names: new Set<string>() };

      twin.names.add(preset.name.toLowerCase());
      twins.set(identity, twin);
    }

    for (const preset of index.allPresets()) {
      const plugin = index.plugin(preset.pluginId);
      const hidden = plugin !== undefined && plugin.format === "vst3" && !plugin.bridged && !plugin.measuring && index.usable(plugin.id) && !hosts.has(preset.id);
      const twin = hidden ? twins.get(PluginIdentity.of(plugin)) : undefined;

      if (twin === undefined || PresetOrigin.of(preset) === null || twin.names.has(preset.name.toLowerCase())) {
        continue;
      }

      hosts.set(preset.id, twin.host);
    }

    return hosts;
  }
}
