import { SOUND_SEARCH_NOUNS } from "@/Application/Audio/Config/SoundSearchConfig";

import { PLUGIN_EFFECT_WORDS } from "../Config/PluginEffectWords";
import { PLUGIN_SOUND_WORDS } from "../Config/PluginSoundWords";
import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";

export class PluginNameMatch
{
  private static readonly SHORTEST = 5;

  private static readonly LATER_PART = 6;

  private static readonly WORDS = 3;

  static named(plugins: readonly IndexedPlugin[], text: string): { readonly ids: ReadonlySet<string>; readonly words: ReadonlySet<string> }
  {
    const tokens = text.toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token !== "");
    const runs = new Map<string, readonly string[]>();

    for (let start = 0; start < tokens.length; start += 1) {
      for (let length = 1; length <= PluginNameMatch.WORDS && start + length <= tokens.length; length += 1) {
        const run = tokens.slice(start, start + length);

        runs.set(run.join(""), run);
      }
    }

    const found = plugins
      .map((plugin) => ({ plugin, key: PluginNameMatch.keys(plugin.name).filter((key) => runs.has(key)).sort((left, right) => right.length - left.length)[0] }))
      .filter((entry): entry is { plugin: IndexedPlugin; key: string } => entry.key !== undefined);

    const longest = Math.max(0, ...found.map((entry) => entry.key.length));
    const best = found.filter((entry) => entry.key.length === longest);

    return { ids: new Set(best.map((entry) => entry.plugin.id)), words: new Set(best.flatMap((entry) => runs.get(entry.key) ?? [])) };
  }

  private static keys(name: string): string[]
  {
    const parts = name
      .split(/[\s_.-]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[a-zA-Z])(?=\d)/u)
      .map((part) => part.toLowerCase().replace(/[^a-z0-9]+/gu, ""))
      .filter((part) => part !== "");

    const starts = parts.map((_, index) => parts.slice(0, index + 1).join("")).filter((key, index) => PluginNameMatch.distinct(key, index === 0));
    const later = parts.slice(1).filter((part) => part.length >= PluginNameMatch.LATER_PART && PluginNameMatch.distinct(part, true));

    return [...starts, ...later];
  }

  private static distinct(key: string, alone: boolean): boolean
  {
    if (alone && key.length < PluginNameMatch.SHORTEST && !/\d/u.test(key)) {
      return false;
    }

    return !SOUND_SEARCH_NOUNS.has(key) && PLUGIN_SOUND_WORDS[key] === undefined && PLUGIN_EFFECT_WORDS[key] === undefined;
  }
}
