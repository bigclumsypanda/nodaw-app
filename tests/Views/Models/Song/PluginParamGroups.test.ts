import { describe, expect, it } from "vitest";

import type { PluginControl } from "@/Application/Plugins/Interfaces/PluginControl";
import { PluginParamGroups } from "@/Views/Models/Song/Models/PluginParamGroups";
import { PluginParamKinds } from "@/Views/Models/Song/Models/PluginParamKinds";

const param = (id: number, name: string, extra: Partial<PluginControl> = {}): PluginControl => ({
  id,
  name,
  group: "",
  value: 0.5,
  text: null,
  min: 0,
  max: 1,
  range: null,
  steps: null,
  main: false,
  ...extra,
});

describe("PluginParamGroups", () => {
  it("groups by the plugin's own group, else by the prefix the names carry", () => {
    const groups = PluginParamGroups.of([param(1, "In Gain"), param(2, "Chorus: Rate"), param(3, "Chorus: Depth"), param(4, "Cutoff", { group: "Filter" })], "Main controls");

    expect(groups.map((group) => [group.title, group.params.map((entry) => entry.label)])).toEqual([
      ["", ["In Gain"]],
      ["Chorus", ["Rate", "Depth"]],
      ["Filter", ["Cutoff"]],
    ]);
  });

  it("puts a long list's main controls first, once", () => {
    const params = Array.from({ length: 14 }, (_, at) => param(at, `Knob ${at}`, { main: at < 2 }));
    const groups = PluginParamGroups.of(params, "Main controls");

    expect(groups[0]?.title).toBe("Main controls");
    expect(groups.flatMap((group) => group.params)).toHaveLength(14);
  });

  it("draws an on/off parameter as a switch", () => {
    expect(PluginParamKinds.isSwitch(param(1, "Bypass", { steps: 1 }))).toBe(true);
    expect(PluginParamKinds.isSwitch(param(2, "Distortion Plus: On/Off", { text: "On" }))).toBe(true);
    expect(PluginParamKinds.isSwitch(param(3, "Mix", { text: "50%" }))).toBe(false);
  });
});
