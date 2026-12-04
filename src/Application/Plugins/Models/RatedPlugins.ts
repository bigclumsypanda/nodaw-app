import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";
import type { PluginQuality } from "../Types/PluginQuality";
import type { PluginIndex } from "./PluginIndex";

export class RatedPlugins
{
  private static readonly LIMIT = 10;

  private static readonly LABELS = {
    pro: "professional",
    good: "good",
    basic: "basic (ranked with the built-in synths)",
  } satisfies Record<PluginQuality, string>;

  static lines(index: PluginIndex, plugins: readonly IndexedPlugin[]): string[]
  {
    const marked = new Map<PluginQuality, Set<string>>();

    for (const plugin of plugins) {
      const profile = index.profile(plugin.id);

      if (profile.rating === null) {
        continue;
      }

      const names = marked.get(profile.rating) ?? new Set<string>();

      names.add(profile.product ?? plugin.name);
      marked.set(profile.rating, names);
    }

    return (["pro", "good", "basic"] as const)
      .filter((rating) => marked.has(rating))
      .map((rating) => `- the user marks these plugins ${RatedPlugins.LABELS[rating]}: ${[...(marked.get(rating) ?? [])].slice(0, RatedPlugins.LIMIT).join(", ")}`);
  }
}
