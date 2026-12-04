import { PLUGIN_NAME_KIND_PHRASES, PLUGIN_NAME_KIND_WORDS } from "../Config/PluginNameKindsConfig";
import type { InstrumentKind } from "../Types/InstrumentKind";

export class PluginKindGuess
{
  static fromName(name: string): InstrumentKind[]
  {
    const tokens = PluginKindGuess.tokens(name);
    const phrases = tokens.slice(1).flatMap((token, at) => PLUGIN_NAME_KIND_PHRASES[`${tokens[at] ?? ""} ${token}`] ?? []);

    if (phrases.length > 0) {
      return [...new Set(phrases)];
    }

    return [...new Set(tokens.flatMap((token) => PLUGIN_NAME_KIND_WORDS[token] ?? []))];
  }

  private static tokens(name: string): string[]
  {
    const spaced = name.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/([a-zA-Z])([0-9])/gu, "$1 $2");

    return spaced.toLowerCase().split(/[^a-z0-9]+/u).filter((token) => token !== "");
  }
}
