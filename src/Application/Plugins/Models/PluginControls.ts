import type { PluginParamInfo, PluginParamPage } from "@/Application/Ports/Interfaces/PluginScanReport";

import { PLUGIN_CONTROL_SYNONYMS, PLUGIN_DISPLAY_PARAM, PLUGIN_MAIN_CONTROLS_MAX } from "../Config/PluginMacroSynonyms";
import type { PluginControl } from "../Interfaces/PluginControl";
import { PluginMacroMapper } from "./PluginMacroMapper";

export class PluginControls
{
  private static readonly READ_BACK_TOLERANCE = 1e-5;

  private static readonly FAMILY = 4;

  static ordered(infos: readonly PluginParamInfo[], pages: readonly PluginParamPage[], values: ReadonlyMap<number, number>): PluginControl[]
  {
    const usable = infos.filter((info) => info.automatable && !info.hidden && info.bypass !== true);
    const byId = new Map(usable.map((info) => [info.id, info]));
    const paged = pages.flatMap((page) => page.params.map((id) => ({ id, group: page.name })));
    const sounding = usable.filter((info) => !PLUGIN_DISPLAY_PARAM.test(info.name));
    const proposed = new Set([...PluginMacroMapper.propose(sounding, values).map((candidate) => candidate.id), ...PluginMacroMapper.named(sounding, PLUGIN_CONTROL_SYNONYMS).map((info) => info.id)]);
    const unpaged = PluginControls.firstOfFamilies(usable.filter((info) => proposed.has(info.id)), usable).slice(0, PLUGIN_MAIN_CONTROLS_MAX);
    const main = paged.length > 0 ? paged : unpaged.map((info) => ({ id: info.id, group: "" }));
    const first = main.filter((entry, index) => byId.has(entry.id) && main.findIndex((other) => other.id === entry.id) === index);
    const taken = new Set(first.map((entry) => entry.id));
    const rest = usable.filter((info) => !taken.has(info.id)).sort((left, right) => left.module.localeCompare(right.module));

    return [
      ...first.flatMap((entry) => {
        const info = byId.get(entry.id);

        return info === undefined ? [] : [PluginControls.control(info, values, { group: entry.group || info.module, main: true })];
      }),
      ...rest.map((info) => PluginControls.control(info, values, { group: info.module, main: false })),
    ];
  }

  private static firstOfFamilies(proposed: readonly PluginParamInfo[], usable: readonly PluginParamInfo[]): PluginParamInfo[]
  {
    const family = (info: PluginParamInfo): string | null => /\d+\s*$/u.test(info.name) ? info.name.replace(/\s*\d+\s*$/u, "").toLowerCase() : null;
    const sizes = new Map<string, number>();

    for (const info of usable) {
      const name = family(info);

      if (name !== null) {
        sizes.set(name, (sizes.get(name) ?? 0) + 1);
      }
    }

    const seen = new Set<string>();

    return proposed.filter((info) => {
      const name = family(info);

      if (name === null || (sizes.get(name) ?? 0) < PluginControls.FAMILY) {
        return true;
      }

      if (seen.has(name)) {
        return false;
      }

      seen.add(name);

      return true;
    });
  }

  static matching(controls: readonly PluginControl[], query: string): PluginControl[]
  {
    const words = query.toLowerCase().split(/\s+/u).filter((word) => word !== "");

    return controls.filter((control) => words.every((word) => `${control.group} ${control.name}`.toLowerCase().includes(word)));
  }

  private static control(info: PluginParamInfo, values: ReadonlyMap<number, number>, placed: { readonly group: string; readonly main: boolean }): PluginControl
  {
    const given = values.get(info.id) ?? info.value;
    const readBack = Math.abs(given - info.value) <= Math.max(Math.abs(info.max - info.min) * PluginControls.READ_BACK_TOLERANCE, 1e-9);
    const value = readBack ? info.value : given;
    const text = readBack ? info.valueText : null;
    const [low, , high] = info.text;

    return {
      id: info.id,
      name: info.name,
      group: placed.group,
      value,
      text,
      min: info.min,
      max: info.max,
      range: low !== undefined && high !== undefined ? [low, high] : null,
      steps: info.stepped ? Math.max(1, Math.round(info.max - info.min)) : null,
      main: placed.main,
    };
  }
}
