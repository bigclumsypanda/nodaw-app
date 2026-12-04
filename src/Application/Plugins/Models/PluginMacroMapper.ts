import type { PluginParamInfo } from "@/Application/Ports/Interfaces/PluginScanReport";

import { PLUGIN_MACRO_LIMITS, PLUGIN_MACRO_SYNONYMS, PLUGIN_OWN_MACRO } from "../Config/PluginMacroSynonyms";
import type { PluginMacroCandidate } from "../Interfaces/PluginMacroCandidate";

export class PluginMacroMapper
{
  static propose(infos: readonly PluginParamInfo[], values: ReadonlyMap<number, number>, reserved: ReadonlySet<string> = new Set()): PluginMacroCandidate[]
  {
    const usable = infos.filter((info) => info.automatable && !info.hidden && !info.enumerated && info.max > info.min);
    const candidates: PluginMacroCandidate[] = [];
    const names = new Set(reserved);

    const take = (info: PluginParamInfo, name: string): void => {
      if (candidates.length >= PLUGIN_MACRO_LIMITS.max || candidates.some((candidate) => candidate.id === info.id)) {
        return;
      }

      const unique = PluginMacroMapper.unique(name, names);

      candidates.push({ name: unique, id: info.id, min: info.min, max: info.max, value: values.get(info.id) ?? info.default });
    };

    for (const info of usable) {
      const own = PluginMacroMapper.ownMacro(info);

      if (own !== null) {
        take(info, own);
      }
    }

    for (const synonym of PLUGIN_MACRO_SYNONYMS) {
      const match = PluginMacroMapper.best(usable, synonym.patterns, synonym.prefer ?? []);

      if (match !== null && !candidates.some((candidate) => candidate.name === synonym.macro)) {
        take(match, synonym.macro);
      }
    }

    return candidates;
  }

  static named(infos: readonly PluginParamInfo[], synonyms: readonly (readonly (readonly string[])[])[]): PluginParamInfo[]
  {
    const usable = infos.filter((info) => info.automatable && !info.hidden && info.max > info.min);
    const found: PluginParamInfo[] = [];

    for (const patterns of synonyms) {
      const match = PluginMacroMapper.best(usable.filter((info) => !found.includes(info)), patterns, []);

      if (match !== null) {
        found.push(match);
      }
    }

    return found;
  }

  private static ownMacro(info: PluginParamInfo): string | null
  {
    const match = PLUGIN_OWN_MACRO.exec(info.name.trim());

    if (match === null) {
      return null;
    }

    const label = (match[2] ?? "").trim();
    const named = label.toLowerCase().replace(/[^a-z0-9]+/gu, "_").replace(/^_+|_+$/gu, "");

    return /^[a-z]/u.test(named) ? named.slice(0, 32) : `macro${match[1] ?? ""}`;
  }

  private static best(infos: readonly PluginParamInfo[], patterns: readonly (readonly string[])[], prefer: readonly string[]): PluginParamInfo | null
  {
    const words = (text: string): string[] => text.toLowerCase().replace(/(?<=[a-z])(?=\d)|(?<=\d)(?=[a-z])/gu, " ").split(/[^a-z0-9]+/u).filter((word) => word !== "");

    for (const pattern of patterns) {
      const matches = infos.filter((info) => {
        const found = new Set(words(`${info.module} ${info.name}`));

        return pattern.every((word) => found.has(word));
      });

      if (matches.length > 0) {
        const preferred = matches.find((info) => prefer.some((word) => `${info.module} ${info.name}`.toLowerCase().includes(word)));
        const exact = matches.find((info) => words(info.name).filter((word) => !/^\d+$/u.test(word)).join(" ") === pattern.join(" "));

        return preferred ?? exact ?? matches[0]!;
      }
    }

    return null;
  }

  private static unique(name: string, taken: Set<string>): string
  {
    let candidate = name;

    for (let index = 2; taken.has(candidate); index += 1) {
      candidate = `${name}${index}`;
    }

    taken.add(candidate);

    return candidate;
  }
}
