import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";

import type { PluginParamGroup } from "../Interfaces/PluginParamGroup";

export class PluginParamGroups
{
  private static readonly MAIN_AFTER = 12;

  private static readonly PREFIX = /^([^:]{1,40}):\s+(.+)$/u;

  static of(params: readonly PluginControl[], mainTitle: string): readonly PluginParamGroup[]
  {
    const groups = new Map<string, PluginParamGroup["params"][number][]>();
    const main = params.length > PluginParamGroups.MAIN_AFTER ? params.filter((param) => param.main) : [];

    for (const param of params.filter((entry) => !main.includes(entry))) {
      const { group, label } = PluginParamGroups.place(param);

      groups.set(group, [...(groups.get(group) ?? []), { param, label }]);
    }

    const listed = [...groups].map(([title, entries]) => ({ title, params: entries }));
    const head = main.length === 0 ? [] : [{ title: mainTitle, params: main.map((param) => ({ param, label: param.name })) }];

    return [...head, ...listed];
  }

  private static place(param: PluginControl): { readonly group: string; readonly label: string }
  {
    const prefixed = PluginParamGroups.PREFIX.exec(param.name);

    if (param.group !== "") {
      return { group: param.group, label: prefixed?.[1] === param.group ? (prefixed[2] ?? param.name) : param.name };
    }

    if (prefixed !== null) {
      return { group: prefixed[1] ?? "", label: prefixed[2] ?? param.name };
    }

    return { group: "", label: param.name };
  }
}
