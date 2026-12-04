import type { IndexedPreset } from "@/Application/Plugins/Interfaces/IndexedPreset";

export class PluginEffectGroups
{
  static byPlugin(presets: readonly IndexedPreset[]): readonly (readonly [string, readonly IndexedPreset[]])[]
  {
    const groups = new Map<string, IndexedPreset[]>();

    for (const preset of presets) {
      groups.set(preset.pluginId, [...(groups.get(preset.pluginId) ?? []), preset]);
    }

    return [...groups];
  }

  static plugins(
    presets: readonly IndexedPreset[],
    describe: (pluginId: string) => { readonly name: string; readonly format: string },
  ): readonly { readonly id: string; readonly name: string; readonly count: number }[]
  {
    const counts = new Map<string, number>();

    for (const preset of presets) {
      counts.set(preset.pluginId, (counts.get(preset.pluginId) ?? 0) + 1);
    }

    const entries = [...counts].map(([id, count]) => ({ id, count, ...describe(id) }));
    const names = entries.map((entry) => entry.name);
    const shared = (name: string): boolean => names.indexOf(name) !== names.lastIndexOf(name);

    return entries.map((entry) => ({ id: entry.id, count: entry.count, name: shared(entry.name) ? `${entry.name} · ${entry.format.toUpperCase()}` : entry.name })).sort((a, b) =>
      a.name.localeCompare(b.name)
    );
  }
}
