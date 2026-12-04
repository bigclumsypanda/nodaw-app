import { describe, expect, it } from "vitest";

import { PluginControls } from "@/Application/Plugins/Models/PluginControls";
import { PluginParamTuning } from "@/Application/Plugins/Models/PluginParamTuning";
import type { PluginParamInfo } from "@/Application/Ports/Interfaces/PluginScanReport";

const param = (id: number, name: string, module: string, extra: Partial<PluginParamInfo> = {}): PluginParamInfo => ({
  id,
  name,
  module,
  min: 0,
  max: 1,
  default: 0.5,
  stepped: false,
  enumerated: false,
  hidden: false,
  automatable: true,
  text: ["0 %", "50 %", "100 %"],
  value: 0.5,
  valueText: "50 %",
  ...extra,
});

const INFOS = [
  param(1, "Gain", "Band 1"),
  param(2, "Gain", "Band 2"),
  param(3, "Threshold", "Dynamics", { min: -60, max: 0, value: -20, valueText: "-20.0 dB" }),
  param(4, "Ratio", "Dynamics", { stepped: true, max: 5 }),
  param(5, "Bypass", "", { bypass: true }),
  param(6, "Internal", "", { hidden: true }),
];

describe("PluginControls", () => {
  it("puts the plugin's own pages first, in page order, and leaves out what cannot be set", () => {
    const controls = PluginControls.ordered(INFOS, [{ section: "Main", name: "Dynamics", params: [4, 3] }], new Map([[3, -18]]));

    expect(controls.map((control) => [control.id, control.main, control.group])).toEqual([
      [4, true, "Dynamics"],
      [3, true, "Dynamics"],
      [1, false, "Band 1"],
      [2, false, "Band 2"],
    ]);

    expect(controls[1]).toMatchObject({ value: -18, text: null });
    expect(controls[0]?.steps).toBe(5);
    expect(PluginControls.matching(controls, "band 2").map((control) => control.id)).toEqual([2]);
  });

  it("without pages, finds an effect's well-known controls by name, in the plugin's own order", () => {
    const compressor = [
      param(10, "Attack threshold", ""),
      param(11, "Attack time", ""),
      param(12, "Ratio", ""),
      param(13, "Makeup gain", ""),
      param(14, "Sidechain mode", "", { stepped: true, enumerated: true, max: 3 }),
      param(15, "Wet gain", ""),
      param(16, "Gain reduction visibility Left", ""),
    ];

    const main = PluginControls.ordered(compressor, [], new Map()).filter((control) => control.main).map((control) => control.name);

    expect(main).toEqual(["Attack threshold", "Attack time", "Ratio", "Makeup gain", "Wet gain"]);
  });

  it("offers an equalizer's band frequency, gain and Q as its main controls, of numbered band copies only the first", () => {
    const bands = [0, 1, 2, 3].flatMap((
      band,
    ) => [param(100 + band * 10, `Freq${band}`, ""), param(101 + band * 10, `Gain${band}`, ""), param(102 + band * 10, `Q${band}`, ""), param(103 + band * 10, `Threshold (dB)${band}`, "")]);

    const equalizer = [param(1, "Filter Structure", "", { stepped: true, max: 3 }), param(2, "Output Gain", ""), ...bands];
    const main = PluginControls.ordered(equalizer, [], new Map()).filter((control) => control.main).map((control) => control.name);

    expect(main).toEqual(["Freq0", "Gain0", "Q0", "Threshold (dB)0"]);
  });

  it("keeps the plugin's text when its read-back only rounds the value it was given", () => {
    const rounded = [param(3, "Threshold", "Dynamics", { min: -60, max: 0, value: -12.600000381469727, valueText: "-12.60 dB" })];
    const [control] = PluginControls.ordered(rounded, [], new Map([[3, -12.6]]));

    expect(control).toMatchObject({ value: -12.600000381469727, text: "-12.60 dB" });
  });
});

describe("PluginParamTuning", () => {
  it("names parameters by id, name or group/name, keeps the plugin's words and never guesses (a number outside the range included)", () => {
    const tuned = PluginParamTuning.resolve({ Threshold: "-24 dB", "Band 2/Gain": 1.5, Gain: 0.2, Bypass: 1, Knee: 3, "4": 2 }, INFOS);

    expect(tuned.texts).toEqual({ "3": "-24 dB" });
    expect(tuned.params).toEqual({ "4": 2 });
    expect(tuned.notApplied.map((entry) => entry.param)).toEqual(["Band 2/Gain", "Gain", "Bypass", "Knee"]);
    expect(tuned.notApplied[0]?.reason).toContain("takes 0..1");
    expect(tuned.notApplied[1]?.reason).toContain("Band 1/Gain (id 1)");
  });
});
