import type { IndexedPlugin } from "../Interfaces/IndexedPlugin";

export class PluginIdentity
{
  static of(plugin: Pick<IndexedPlugin, "vendor" | "name" | "kind">): string
  {
    const plain = (text: string): string => text.toLowerCase().replace(/\b(?:vst3?|clap)\b/gu, "").replace(/[^a-z0-9]+/gu, " ").trim();

    return `${plain(plugin.vendor)}|${plain(plugin.name)}|${plugin.kind}`;
  }
}
