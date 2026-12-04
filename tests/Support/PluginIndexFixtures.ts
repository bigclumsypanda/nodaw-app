import type { PluginScanReport } from "@/Application/Ports/Interfaces/PluginScanReport";

import { TONE_PLUGIN } from "./PluginFixtures";

export const TONE_SCAN: PluginScanReport = {
  path: TONE_PLUGIN.file,
  plugins: [
    {
      id: TONE_PLUGIN.id,
      format: TONE_PLUGIN.format,
      name: TONE_PLUGIN.name,
      vendor: TONE_PLUGIN.vendor,
      version: TONE_PLUGIN.version,
      features: ["instrument", "synthesizer"],
      kind: "instrument",
      error: null,
      params: [
        { id: 1, name: "Level", module: "Amp", min: 0, max: 1, default: 0.25, stepped: false, enumerated: false, hidden: false, automatable: true, text: [], value: 0.25, valueText: null },
        { id: 2, name: "Cutoff", module: "Filter", min: 20, max: 20_000, default: 1_000, stepped: false, enumerated: false, hidden: false, automatable: true, text: [], value: 1_000, valueText: null },
        { id: 3, name: "Wave", module: "Osc", min: 0, max: 3, default: 0, stepped: true, enumerated: true, hidden: false, automatable: true, text: [], value: 0, valueText: null },
        { id: 4, name: "Macro 1", module: "", min: 0, max: 1, default: 0, stepped: false, enumerated: false, hidden: true, automatable: true, text: [], value: 0, valueText: null },
      ],
    },
  ],
  presets: [
    { name: "Quiet", file: "/presets/Tone/Pads/Quiet.tone", key: "quiet", pluginIds: [TONE_PLUGIN.id], features: [], creators: ["NoDAW"], description: "A soft pad" },
    { name: "Loud", file: "/presets/Tone/Leads/Loud.tone", key: "loud", pluginIds: [TONE_PLUGIN.id], features: [], creators: [], description: null },
  ],
};
