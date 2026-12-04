import { describe, expect, it } from "vitest";

import { PluginParamRangeGuard } from "@/Application/Agents/Models/PluginParamRangeGuard";
import { PluginIndex } from "@/Application/Plugins/Models/PluginIndex";
import { PluginIndexBuilder } from "@/Application/Plugins/Models/PluginIndexBuilder";
import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";
import { ScoreParser } from "@/Domain/Music/Score/Models/ScoreParser";
import type { ScoreCommand } from "@/Domain/Transactions/Types/ScoreCommand";

const FILTER_SCAN: PluginScanReport = {
  path: "/plugins/filter.clap",
  plugins: [{
    id: "org.nodaw.test.filter",
    format: "clap",
    name: "Filter",
    vendor: "",
    version: "",
    features: ["audio-effect", "filter"],
    kind: "effect",
    error: null,
    params: [{
      id: 7,
      name: "Cutoff",
      module: "",
      min: 20,
      max: 20_000,
      default: 1_000,
      stepped: false,
      enumerated: false,
      hidden: false,
      automatable: true,
      text: ["20 Hz", "1 kHz", "20 kHz"],
      value: 1_000,
      valueText: "1 kHz",
    }],
  }],
  presets: [],
};

const SCORE = ScoreParser.parse({ text: "song tempo=120\nform A:1\nplugin filter = org.nodaw.test.filter\ntrack lead sound=synth/warm-pad role=lead\nfx lead = plugin filter/default\n" });

const macro = (range: string | null, defaultValue: string | null): ScoreCommand => ({ kind: "setMacro", track: "lead", name: "Cut", target: "fx.filter.param:7", range, defaultValue });

describe("PluginParamRangeGuard", () => {
  it("checks only the range and default a macro gives, in the plugin's plain values", () => {
    const index = new PluginIndex();
    const built = PluginIndexBuilder.build([FILTER_SCAN]);

    index.replace(built.plugins, built.presets);

    const screened = PluginParamRangeGuard.screen(SCORE, [macro("100..6000", null), macro("100..6000", ""), macro("100..6000", "0"), macro("0..1", "0.5")], index);

    expect(screened.commands).toHaveLength(2);
    expect(screened.rejected).toHaveLength(2);
    expect(screened.rejected[0]).toContain("not 0;");
    expect(screened.rejected[1]).toContain("takes plain values 20..20000 (the plugin shows 20 Hz..20 kHz), not 0, 1");
  });
});
