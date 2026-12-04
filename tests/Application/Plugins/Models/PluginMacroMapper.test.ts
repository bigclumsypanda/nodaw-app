import { describe, expect, it } from "vitest";

import { PluginMacroMapper } from "@/Application/Plugins/Models/PluginMacroMapper";
import type { PluginParamInfo } from "@/Application/Ports/Interfaces/PluginScanReport";

function param(id: number, name: string, module = "", extra: Partial<PluginParamInfo> = {}): PluginParamInfo
{
  return { id, name, module, min: 0, max: 1, default: 0.5, stepped: false, enumerated: false, hidden: false, automatable: true, text: [], value: 0.5, valueText: null, ...extra };
}

describe("PluginMacroMapper", () => {
  it("names the plugin's own macros, then finds well-known controls by name", () => {
    const infos = [
      param(1, "M1: Wobble"),
      param(2, "M2: -"),
      param(10, "Attack", "Filter EG"),
      param(11, "Attack", "Amp EG"),
      param(12, "Filter 1 Cutoff", "Filter", { min: 20, max: 20_000 }),
      param(13, "Volume", "Global"),
      param(14, "Osc Type", "", { enumerated: true }),
      param(15, "Release", "", { hidden: true }),
    ];

    const proposed = PluginMacroMapper.propose(infos, new Map([[12, 4_000]]));

    expect(proposed.map((candidate) => [candidate.name, candidate.id])).toEqual([
      ["wobble", 1],
      ["macro2", 2],
      ["brightness", 12],
      ["attack", 11],
      ["level", 13],
    ]);

    expect(proposed.find((candidate) => candidate.id === 12)).toMatchObject({ min: 20, max: 20_000, value: 4_000 });
  });

  it("proposes at most eight", () => {
    const infos = Array.from({ length: 12 }, (_, index) => param(index, `Macro ${index + 1}`));

    expect(PluginMacroMapper.propose(infos, new Map())).toHaveLength(8);
  });
});
