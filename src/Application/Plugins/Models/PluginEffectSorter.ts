import { PLUGIN_EFFECT_FALLBACK_TYPE, PLUGIN_EFFECT_PRODUCT_TYPES, PLUGIN_EFFECT_TYPES } from "../Config/PluginEffectTypes";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";

export class PluginEffectSorter
{
  static typeOf(plugin: Pick<IndexedPlugin, "name" | "features">): string
  {
    const name = new Set(plugin.name.toLowerCase().split(/[^a-z0-9-]+/u));
    const byFeature = PLUGIN_EFFECT_TYPES.find(([, words]) => words.some((word) => plugin.features.includes(word)));
    const byProduct = PLUGIN_EFFECT_PRODUCT_TYPES[plugin.name.toLowerCase().replace(/[^a-z0-9]+/gu, "")];
    const byName = PLUGIN_EFFECT_TYPES.find(([, words]) => words.some((word) => name.has(word)));

    return byFeature?.[0] ?? byProduct ?? byName?.[0] ?? PLUGIN_EFFECT_FALLBACK_TYPE;
  }

  static byType(plugins: readonly IndexedPlugin[]): ReadonlyMap<string, readonly IndexedPlugin[]>
  {
    const types = new Map<string, IndexedPlugin[]>();

    for (const plugin of plugins) {
      const type = PluginEffectSorter.typeOf(plugin);

      types.set(type, [...(types.get(type) ?? []), plugin]);
    }

    return new Map([...types].sort((left, right) => PluginEffectSorter.rank(left[0]) - PluginEffectSorter.rank(right[0])));
  }

  static families(plugins: readonly IndexedPlugin[]): string
  {
    const names = plugins.map((plugin) => plugin.name.replace(/\s+(?:mono|stereo|leftright|midside|x\d+)\b/giu, "").trim());

    return [...new Set(names)].slice(0, 4).join(", ");
  }

  private static rank(type: string): number
  {
    const index = PLUGIN_EFFECT_TYPES.findIndex(([candidate]) => candidate === type);

    return index === -1 ? PLUGIN_EFFECT_TYPES.length : index;
  }
}
